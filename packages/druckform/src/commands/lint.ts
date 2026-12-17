import fs from "node:fs";
import path from "node:path";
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
import { loadStyle } from "../style/validate.js";
import { loadAllTemplates } from "../template/loader.js";
import { resolveTemplate } from "../template/resolver.js";
import { formatFinding } from "./finding-format.js";
import {
  formatProfileLine,
  readRootFrontmatter,
  resolveProfile,
  tryResolveProfile,
} from "./profile.js";

// When compiled individually (source/tests): src/commands/ → ../../templates = druckform/templates
// When bundled into dist/cli.js:              dist/        → ../templates   = druckform/templates
const _t1 = path.resolve(new URL("../../templates", import.meta.url).pathname);
const BUNDLED_TEMPLATES = fs.existsSync(_t1)
  ? _t1
  : path.resolve(new URL("../templates", import.meta.url).pathname);

/** The message for a directive name no component in the template answers to. */
function unknownComponentMessage(name: string): string {
  return `Unknown component '${name}'`;
}

/** The finding for parameters the component's schema rejects, or undefined when they are valid. */
function paramFinding(
  name: string,
  entry: ResolvedComponentEntry,
  params: Record<string, string>,
  location: Pick<Finding, "file" | "line">,
): Finding | undefined {
  try {
    entry.def.schema.parse(stripEngineAttrs({ ...entry.defaults, ...params }));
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
  resolved: ResolvedTemplate,
  findings: Finding[],
  rootDir?: string,
): void {
  walkInline(node, (token, at) => {
    const meta = token.meta as { name: string; params: Record<string, string> };
    // `raw` is the one inline directive the emitter handles itself.
    if (meta.name === "raw") return true;
    const entry = resolved.components[meta.name];
    const location = at(rootDir);
    if (!entry) {
      findings.push({
        severity: "error",
        component: meta.name,
        message: unknownComponentMessage(meta.name),
        ...location,
      });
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
function lintNodes(
  nodes: ASTNode[],
  resolved: ResolvedTemplate,
  findings: Finding[],
  rootDir?: string,
): void {
  // Finding location: file relative to the root document (when known) + line in that file.
  const at = (block: { sourceFile?: string; sourceLine: number }) => ({
    ...(rootDir !== undefined &&
      block.sourceFile !== undefined && {
        file: path.relative(rootDir, block.sourceFile).split(path.sep).join("/"),
      }),
    line: block.sourceLine,
  });
  for (const node of nodes) {
    if (node.type === "text") {
      lintInline(node, resolved, findings, rootDir);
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
      lintNodes(node.block.children, resolved, findings, rootDir);
      continue;
    }
    // Renderer-internal names cannot be invoked as a directive, even though they
    // ARE registered components — the composer throws on them, so lint must too.
    if (node.block.name === "document" || node.block.name.startsWith("block:")) {
      findings.push({
        severity: "error",
        component: node.block.name,
        message: `Component '${node.block.name}' is renderer-internal and cannot be used as a directive`,
        ...at(node.block),
      });
      continue;
    }
    // Validate component name
    if (!resolved.components[node.block.name]) {
      findings.push({
        severity: "error",
        component: node.block.name,
        message: unknownComponentMessage(node.block.name),
        ...at(node.block),
      });
    } else {
      const found = paramFinding(
        node.block.name,
        resolved.components[node.block.name] as ResolvedComponentEntry,
        node.block.params,
        at(node.block),
      );
      if (found) findings.push(found);
    }
    // Recurse into children
    lintNodes(node.block.children, resolved, findings, rootDir);
  }
}

export async function lintCommand(
  templateArg: string | undefined,
  inFile: string,
  stylePath: string | undefined,
  json: boolean,
  strict = false,
  options: { profile?: string; includeDrafts?: boolean; allowTodos?: boolean } = {},
): Promise<void> {
  let doc: ParsedDocument;
  try {
    doc = parseDocument(inFile);
  } catch (err) {
    if (!(err instanceof DocumentError)) throw err;
    // The root file's frontmatter still decides the profile, so the contract reports it.
    const profile = tryResolveProfile(options, readRootFrontmatter(inFile));
    emitLint(
      {
        schemaVersion: "1",
        ok: false,
        findings: [documentErrorToFinding(err)],
        ...(profile && { profile }),
      },
      json,
    );
    process.exit(1);
  }

  let profile: ProfileInfo;
  try {
    profile = resolveProfile(options, doc.frontmatter);
  } catch (err) {
    if (!(err instanceof DocumentError)) throw err;
    emitLint(
      {
        schemaVersion: "1",
        ok: false,
        findings: [
          ...doc.findings,
          { severity: "error", component: "frontmatter", message: err.message },
        ],
      },
      json,
    );
    process.exit(1);
  }
  const all = loadAllTemplates(BUNDLED_TEMPLATES, process.env.DRUCKFORM_TEMPLATES_DIR);

  // Template: explicit --template wins; otherwise the document's frontmatter.
  const templateName = templateArg ?? doc.frontmatter.template;
  if (!templateName || !all.has(templateName)) {
    const message = templateName
      ? `Template not found: '${templateName}'`
      : "No template specified — pass --template or set 'template' in the document frontmatter.";
    const contract: LintContract = {
      schemaVersion: "1",
      ok: false,
      findings: [{ severity: "error", component: "template", message }],
      profile,
    };
    emitLint(contract, json);
    process.exit(1);
  }

  const resolved = await resolveTemplate(templateName, all);
  // An invalid audience in a component's defaults would leave its content visible.
  const badDefaults = invalidAudienceDefaults(resolved.components);
  if (badDefaults.length > 0) {
    emitLint(
      {
        schemaVersion: "1",
        ok: false,
        findings: [...escalateUnclosedFences(doc.findings), ...badDefaults],
        profile,
      },
      json,
    );
    process.exit(1);
  }
  const findings: Finding[] = escalateUnclosedFences(doc.findings);

  // Validate component names and required params recursively (handles nested blocks)
  lintNodes(doc.nodes, resolved, findings, doc.rootFile ? path.dirname(doc.rootFile) : undefined);

  // Open todos and client drafts gate lint; inline audience values are always validated.
  findings.push(
    ...visibilityFindings(doc, profile, {
      checkTodos: !options.allowTodos,
      severity: "error",
      checkAudience: true,
      components: resolved.components,
    }),
  );

  // Broken links and section references (warnings), checked against what the profile renders.
  const visibleNodes = filterVisible(
    doc.nodes,
    { profile: profile.name, includeDrafts: profile.includeDrafts },
    resolved.components,
  );
  findings.push(
    ...linkFindings({ ...doc, nodes: visibleNodes }, profile.name, resolved.components),
    ...tableFindings({ ...doc, nodes: visibleNodes }, resolved.components),
    ...landscapeFindings({ ...doc, nodes: visibleNodes }),
    ...changelogFindings({ ...doc, nodes: visibleNodes }),
    ...codeFindings({ ...doc, nodes: visibleNodes }, resolved.components),
    ...chartFindings(
      { ...doc, nodes: visibleNodes },
      resolved.components,
      applyFrontmatterDefaults(resolved.frontmatter, doc.frontmatter),
      resolved.style || stylePath
        ? new Set(
            Object.keys(
              mergeStyle(resolved.style, stylePath ? loadStyle(stylePath) : undefined).tokens
                .colors ?? {},
            ),
          )
        : undefined,
    ),
    ...glossaryFindings(
      { ...doc, nodes: visibleNodes },
      { profile: profile.name, includeDrafts: profile.includeDrafts },
      resolved.components,
    ),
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

  // Token coverage against the effective style (template style + optional external override)
  if (resolved.style || stylePath) {
    const styleConfig = mergeStyle(resolved.style, stylePath ? loadStyle(stylePath) : undefined);
    const required = extractRequiredTokens(resolved);
    findings.push(...checkTokenCoverage(required, resolved, styleConfig));
  }

  const contract: LintContract = {
    schemaVersion: "1",
    ok: !findings.some((f) => f.severity === "error") && !(strict && findings.length > 0),
    findings,
    profile,
  };

  emitLint(contract, json);
  if (!contract.ok) process.exit(1);
}

function emitLint(contract: LintContract, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
    return;
  }
  if (contract.profile) console.error(formatProfileLine(contract.profile));
  if (contract.findings.length === 0) {
    console.log("\u2713 No issues found.");
    return;
  }
  for (const f of contract.findings) console.error(formatFinding(f));
}
