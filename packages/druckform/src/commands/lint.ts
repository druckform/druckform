import path from "node:path";
import { isPart } from "../component/part.js";
import { documentSettings } from "../latex/document-settings.js";
import { changelogFindings } from "../parse/changelog-findings.js";
import { chartFindings } from "../parse/chart-findings.js";
import { codeFindings } from "../parse/code-findings.js";
import { DocumentError, documentErrorToFinding } from "../parse/document-error.js";
import { applyFrontmatterDefaults, validateFrontmatter } from "../parse/frontmatter.js";
import { glossaryFindings } from "../parse/glossary-usage.js";
import { walkInline } from "../parse/inline-walk.js";
import { landscapeFindings } from "../parse/landscape-findings.js";
import { linkFindings } from "../parse/link-findings.js";
import { parseDocument } from "../parse/parser.js";
import { tableFindings } from "../parse/table-findings.js";
import {
  escalateUnclosedFences,
  filterVisible,
  invalidAudienceDefaults,
  isTodoDirective,
  stripEngineAttrs,
} from "../parse/visibility.js";
import { visibilityFindings } from "../parse/visibility-findings.js";
import { findProjectFile } from "../project/project.js";
import { Sandbox } from "../sandbox/sandbox.js";
import type {
  ASTNode,
  Finding,
  LintContract,
  ParsedDocument,
  ProfileInfo,
  ResolvedComponentEntry,
  ResolvedTemplate,
} from "../sdk/types.js";
import { mergeStyle } from "../style/merge.js";
import { checkTokenCoverage, extractRequiredTokens } from "../style/tokens.js";
import { type Catalog, loadCatalog } from "../template/catalog.js";
import { formatFinding } from "./finding-format.js";
import {
  formatProfileLine,
  readRootFrontmatter,
  resolveProfile,
  tryResolveProfile,
} from "./profile.js";
import { resolveErrorFinding, resolveForDocument } from "./resolve-document.js";
import {
  blockLocation,
  type DirectiveScope,
  partFindings,
  unknownComponentFinding,
} from "./unknown-components.js";

/** The finding for parameters the component's schema rejects, or undefined when they are valid. */
function paramFinding(
  name: string,
  entry: ResolvedComponentEntry,
  params: Record<string, string>,
  location: Pick<Finding, "file" | "line">,
): Finding | undefined {
  try {
    entry.def.checks.parse(stripEngineAttrs({ ...entry.defaults, ...params }));
    return undefined;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { severity: "error", component: name, message, ...location };
  }
}

/** The finding for a `ref` whose `kind` names no reference type of the template, or undefined. */
function refTypeFinding(
  name: string,
  entry: ResolvedComponentEntry,
  params: Record<string, string>,
  resolved: ResolvedTemplate,
  location: Pick<Finding, "file" | "line">,
): Finding | undefined {
  if (!isTodoDirective(name, resolved.components, "ref")) return undefined;
  const kind = { ...entry.defaults, ...params }.kind ?? "fig";
  if (resolved.refTypes.includes(kind)) return undefined;
  return {
    severity: "error",
    component: name,
    message: `Unknown reference type '${kind}'; known types: ${resolved.refTypes.join(", ")}`,
    ...location,
  };
}

/** Checks the inline directives of a text node the way the renderer resolves them. */
function lintInline(
  node: Extract<ASTNode, { type: "text" }>,
  scope: DirectiveScope,
  findings: Finding[],
): void {
  const { resolved, rootFile } = scope;
  const rootDir = rootFile ? path.dirname(rootFile) : undefined;
  walkInline(node, (token, at) => {
    const meta = token.meta as { name: string; params: Record<string, string> };
    // `raw` is the one inline directive the emitter handles itself.
    if (meta.name === "raw") return true;
    const entry = resolved.components[meta.name];
    const location = at(rootDir);
    if (!entry) {
      const unknown = unknownComponentFinding(meta.name, scope, node.sourceFile, location);
      if (unknown) findings.push(unknown);
    } else if (isPart(entry.def)) {
      // `partFindings` reports the visible ones.
      return true;
    } else if (entry.def.meta.form !== "inline") {
      findings.push({
        severity: "error",
        component: meta.name,
        message: `Component '${meta.name}' cannot be used inline`,
        ...location,
      });
    } else {
      const found =
        paramFinding(meta.name, entry, meta.params, location) ??
        refTypeFinding(meta.name, entry, meta.params, resolved, location);
      if (found) findings.push(found);
    }
    return true;
  });
}

// Recursive AST walker for linting — visits all levels of nesting
function lintNodes(nodes: ASTNode[], scope: DirectiveScope, findings: Finding[]): void {
  const { resolved, rootFile } = scope;
  for (const node of nodes) {
    if (node.type === "text") {
      lintInline(node, scope, findings);
      continue;
    }
    if (node.type !== "component") continue;
    // `raw` is a reserved directive the composer handles itself; it is never a
    // registered component, so name/param validation must skip it (mirrors the
    // `block.name === "raw"` branch in latex/composer.ts).
    if (node.block.name === "raw") continue;
    // `include` is the reserved transparent block holding an included file's nodes.
    // `internal` and `draft` are transparent too; lint checks hidden content as well.
    const { name } = node.block;
    if (name === "include" || name === "internal" || name === "draft") {
      lintNodes(node.block.children, scope, findings);
      continue;
    }
    // Renderer-internal names cannot be invoked as a directive, even though they
    // ARE registered components — the composer throws on them, so lint must too.
    if (node.block.name === "document" || node.block.name.startsWith("block:")) {
      findings.push({
        severity: "error",
        component: node.block.name,
        message: `Component '${node.block.name}' is renderer-internal and cannot be used as a directive`,
        ...blockLocation(node.block, rootFile),
      });
      continue;
    }
    const location = blockLocation(node.block, rootFile);
    const unknown = unknownComponentFinding(name, scope, node.block.sourceFile, location);
    const entry = resolved.components[name] as ResolvedComponentEntry;
    if (unknown) {
      findings.push(unknown);
    } else if (!isPart(entry.def)) {
      // `partFindings` reports the visible parts.
      const found = paramFinding(name, entry, node.block.params, location);
      if (found) findings.push(found);
    }
    // Recurse into children
    lintNodes(node.block.children, scope, findings);
  }
}

export async function lintCommand(
  templateArg: string | undefined,
  inFile: string,
  stylePath: string | undefined,
  json: boolean,
  strict = false,
  options: {
    profile?: string;
    includeDrafts?: boolean;
    allowTodos?: boolean;
    /** TEST ONLY: folders of kits to load in place. Never set from the command line. */
    kitDirs?: string[];
  } = {},
): Promise<void> {
  const projectFrom = path.dirname(path.resolve(inFile));
  // Looked up before anything can fail, so every contract names the project.
  const project = findProjectFile(projectFrom);
  const emit = (contract: LintContract): void =>
    emitLint({ ...contract, ...(project && { project }) }, json);

  let doc: ParsedDocument;
  try {
    doc = parseDocument(inFile);
  } catch (err) {
    if (!(err instanceof DocumentError)) throw err;
    // The root file's frontmatter still decides the profile, so the contract reports it.
    const profile = tryResolveProfile(options, readRootFrontmatter(inFile));
    emit({
      schemaVersion: "1",
      ok: false,
      findings: [documentErrorToFinding(err)],
      ...(profile && { profile }),
    });
    process.exit(1);
  }

  let profile: ProfileInfo;
  try {
    profile = resolveProfile(options, doc.frontmatter);
  } catch (err) {
    if (!(err instanceof DocumentError)) throw err;
    emit({
      schemaVersion: "1",
      ok: false,
      findings: [
        ...doc.findings,
        { severity: "error", component: "frontmatter", message: err.message },
      ],
    });
    process.exit(1);
  }

  let catalog: Catalog;
  try {
    catalog = loadCatalog({ ...options, projectFrom });
  } catch (err) {
    emit({ schemaVersion: "1", ok: false, findings: [resolveErrorFinding(err)], profile });
    process.exit(1);
  }
  // Lint needs no approval: the code runs without permissions.
  const sandbox = Sandbox.fromCatalog(catalog, "none", projectFrom);
  try {
    const result = await resolveForDocument(doc, templateArg, catalog, sandbox, stylePath);
    if ("error" in result) {
      emit({ schemaVersion: "1", ok: false, findings: [result.error], profile });
      process.exit(1);
    }
    const { resolved, external } = result;
    doc.findings.push(...resolved.warnings);
    // An invalid audience in a component's defaults would leave its content visible.
    const badDefaults = invalidAudienceDefaults(resolved.components);
    if (badDefaults.length > 0) {
      emit({
        schemaVersion: "1",
        ok: false,
        findings: [...escalateUnclosedFences(doc.findings), ...badDefaults],
        profile,
      });
      process.exit(1);
    }
    const findings: Finding[] = escalateUnclosedFences(doc.findings);

    // Validate component names and required params recursively (handles nested blocks)
    const scope = { resolved, catalog, ...(doc.rootFile ? { rootFile: doc.rootFile } : {}) };
    lintNodes(doc.nodes, scope, findings);

    // Open todos and client drafts gate lint; inline audience values are always validated.
    findings.push(
      ...visibilityFindings(doc, profile, {
        checkTodos: !options.allowTodos,
        severity: "error",
        checkAudience: true,
        components: resolved.components,
      }),
    );

    // The effective style: the template's, with the project's and then --style merged on top.
    const styleConfig =
      resolved.style || external.style ? mergeStyle(resolved.style, external.style) : undefined;

    // Broken links and section references (warnings), checked against what the profile renders.
    const visibility = { profile: profile.name, includeDrafts: profile.includeDrafts };
    const visibleNodes = filterVisible(doc.nodes, visibility, resolved.components);
    findings.push(
      ...partFindings(visibleNodes, scope, visibility),
      ...linkFindings({ ...doc, nodes: visibleNodes }, profile.name, resolved.components),
      ...tableFindings({ ...doc, nodes: visibleNodes }, resolved.components),
      ...landscapeFindings({ ...doc, nodes: visibleNodes }),
      ...changelogFindings({ ...doc, nodes: visibleNodes }),
      ...codeFindings({ ...doc, nodes: visibleNodes }, resolved.components),
      ...chartFindings(
        { ...doc, nodes: visibleNodes },
        resolved.components,
        applyFrontmatterDefaults(resolved.frontmatter, doc.frontmatter),
        styleConfig ? new Set(Object.keys(styleConfig.tokens.colors ?? {})) : undefined,
      ),
      ...glossaryFindings({ ...doc, nodes: visibleNodes }, visibility, resolved.components),
    );

    // Validate frontmatter against the template's declared schema
    if (resolved.frontmatter) {
      findings.push(...validateFrontmatter(resolved.frontmatter, doc.frontmatter));
    }

    // Document-wide settings (lang, figure-numbering) — same validation render uses.
    for (const message of documentSettings(
      applyFrontmatterDefaults(resolved.frontmatter, doc.frontmatter),
    ).errors) {
      findings.push({ severity: "error", component: "frontmatter", message });
    }

    // Token coverage against the effective style
    if (styleConfig) {
      const required = extractRequiredTokens(resolved);
      findings.push(...checkTokenCoverage(required, resolved, styleConfig));
    }

    const contract: LintContract = {
      schemaVersion: "1",
      ok: !findings.some((f) => f.severity === "error") && !(strict && findings.length > 0),
      findings,
      profile,
    };

    emit(contract);
    if (!contract.ok) process.exit(1);
  } finally {
    sandbox.close();
  }
}

function emitLint(contract: LintContract, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
    return;
  }
  if (contract.project) console.error(`project: ${contract.project}`);
  if (contract.profile) console.error(formatProfileLine(contract.profile));
  if (contract.findings.length === 0) {
    console.log("\u2713 No issues found.");
    return;
  }
  for (const f of contract.findings) console.error(formatFinding(f));
}
