import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prerenderDiagrams } from "../diagram/pre-render.js";
import { composeDocument } from "../latex/composer.js";
import { documentSettings } from "../latex/document-settings.js";
import { mapErrors, summarizeFinding } from "../latex/error-mapper.js";
import { runTectonic } from "../latex/tectonic.js";
import { changelogFindings } from "../parse/changelog-findings.js";
import { chartFindings } from "../parse/chart-findings.js";
import { codeFindings } from "../parse/code-findings.js";
import { DocumentError, documentErrorToFinding } from "../parse/document-error.js";
import { applyFrontmatterDefaults } from "../parse/frontmatter.js";
import { glossaryFindings } from "../parse/glossary-usage.js";
import { landscapeFindings } from "../parse/landscape-findings.js";
import { linkFindings } from "../parse/link-findings.js";
import { parseDocument } from "../parse/parser.js";
import { tableFindings } from "../parse/table-findings.js";
import { visibilityFindings } from "../parse/visibility-findings.js";
import { filterVisible, invalidAudienceDefaults } from "../parse/visibility.js";
import type {
  Finding,
  ParsedDocument,
  ProfileInfo,
  RenderContract,
  ResolvedTemplate,
  StyleConfig,
  Visibility,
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

/** Attach parse-time warnings to a contract (only when there are any). */
function withWarnings(contract: RenderContract, doc: ParsedDocument): RenderContract {
  return doc.findings.length > 0 ? { ...contract, warnings: doc.findings } : contract;
}

export async function renderToFile(
  doc: ParsedDocument,
  resolved: ResolvedTemplate,
  styleConfig: StyleConfig,
  assetsDir: string,
  outPdf: string,
  diagramSkinBase: string,
  visibility?: Visibility,
): Promise<RenderContract> {
  return withWarnings(
    await renderToFileInner(
      doc,
      resolved,
      styleConfig,
      assetsDir,
      outPdf,
      diagramSkinBase,
      visibility,
    ),
    doc,
  );
}

async function renderToFileInner(
  doc: ParsedDocument,
  resolved: ResolvedTemplate,
  styleConfig: StyleConfig,
  assetsDir: string,
  outPdf: string,
  diagramSkinBase: string,
  visibility?: Visibility,
): Promise<RenderContract> {
  // Required-token check before invoking LaTeX
  const required = extractRequiredTokens(resolved);
  const tokenFindings = checkTokenCoverage(required, resolved, styleConfig);
  if (tokenFindings.length > 0) {
    return {
      schemaVersion: "1",
      status: "error",
      pdf: null,
      error: { summary: summarizeFinding(tokenFindings), findings: tokenFindings },
    };
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-"));
  try {
    // Hidden content is dropped before diagram pre-rendering, so it never reaches LaTeX.
    const effective: Visibility = visibility ?? { profile: "client", includeDrafts: false };
    const visibleDoc: ParsedDocument = {
      ...doc,
      nodes: filterVisible(doc.nodes, effective, resolved.components),
    };
    const diagramMap = await prerenderDiagrams(visibleDoc, styleConfig, workDir, diagramSkinBase);
    let tex: string;
    let sourceMap: import("../sdk/types.js").SourceMap;
    try {
      ({ tex, sourceMap } = composeDocument(
        visibleDoc,
        resolved,
        styleConfig,
        diagramMap,
        assetsDir,
        workDir,
        effective,
      ));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const finding: Finding =
        err instanceof DocumentError
          ? documentErrorToFinding(err)
          : { severity: "error", component: "document", message };
      return {
        schemaVersion: "1",
        status: "error",
        pdf: null,
        error: {
          summary: message,
          findings: [finding],
        },
      };
    }
    const texPath = path.join(workDir, "document.tex");
    fs.writeFileSync(texPath, tex, "utf8");
    const { ok, log } = runTectonic(texPath, outPdf);
    if (ok) {
      return { schemaVersion: "1", status: "ok", pdf: outPdf };
    }
    const findings = mapErrors(
      log,
      sourceMap,
      doc.rootFile ? path.dirname(doc.rootFile) : undefined,
    );
    return {
      schemaVersion: "1",
      status: "error",
      pdf: null,
      error: { summary: summarizeFinding(findings), findings },
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function renderCommand(
  templateArg: string | undefined,
  stylePath: string | undefined,
  inFile: string,
  assetsDir: string,
  outPdf: string,
  json: boolean,
  options: { profile?: string; includeDrafts?: boolean } = {},
): Promise<void> {
  let doc: ParsedDocument;
  try {
    doc = parseDocument(inFile);
  } catch (err) {
    if (!(err instanceof DocumentError)) throw err;
    // The root file's frontmatter still decides the profile, so the contract reports it.
    const profile = tryResolveProfile(options, readRootFrontmatter(inFile));
    const finding = documentErrorToFinding(err);
    emitResult(
      {
        schemaVersion: "1",
        status: "error",
        pdf: null,
        error: { summary: err.message, findings: [finding] },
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
    emitResult(
      withWarnings(
        {
          schemaVersion: "1",
          status: "error",
          pdf: null,
          error: {
            summary: err.message,
            findings: [{ severity: "error", component: "frontmatter", message: err.message }],
          },
        },
        doc,
      ),
      json,
    );
    process.exit(1);
  }

  const all = loadAllTemplates(BUNDLED_TEMPLATES, process.env.DRUCKFORM_TEMPLATES_DIR);

  // Template: explicit --template wins; otherwise the document's frontmatter.
  const templateName = templateArg ?? doc.frontmatter.template;
  if (!templateName) {
    emitError(
      "No template specified — pass --template or set 'template' in the document frontmatter.",
      json,
      doc,
      profile,
    );
    process.exit(1);
  }
  if (!all.has(templateName)) {
    emitError(`Template not found: '${templateName}'`, json, doc, profile);
    process.exit(1);
  }

  const resolved = await resolveTemplate(templateName, all);
  // An invalid audience in a component's defaults would leave its content visible.
  const badDefaults = invalidAudienceDefaults(resolved.components);
  if (badDefaults.length > 0) {
    emitResult(
      withWarnings(
        {
          schemaVersion: "1",
          status: "error",
          pdf: null,
          error: { summary: badDefaults[0]?.message ?? "", findings: badDefaults },
          profile,
        },
        doc,
      ),
      json,
    );
    process.exit(1);
  }
  const settingsErrors = documentSettings(
    applyFrontmatterDefaults(resolved.frontmatter, doc.frontmatter),
  ).errors;
  if (settingsErrors.length > 0) {
    emitResult(
      withWarnings(
        {
          schemaVersion: "1",
          status: "error",
          pdf: null,
          error: {
            summary: settingsErrors[0] ?? "",
            findings: settingsErrors.map((message) => ({
              severity: "error" as const,
              component: "frontmatter",
              message,
            })),
          },
          profile,
        },
        doc,
      ),
      json,
    );
    process.exit(1);
  }
  const visibleNodes = filterVisible(
    doc.nodes,
    { profile: profile.name, includeDrafts: profile.includeDrafts },
    resolved.components,
  );
  const nestedLandscape = landscapeFindings({ ...doc, nodes: visibleNodes });
  const changelogIssues = changelogFindings({ ...doc, nodes: visibleNodes });
  // Unknown `colors=` tokens are left to ctx.color, which fails the render with their name.
  const chartIssues = chartFindings(
    { ...doc, nodes: visibleNodes },
    resolved.components,
    applyFrontmatterDefaults(resolved.frontmatter, doc.frontmatter),
  );
  const codeIssues = codeFindings({ ...doc, nodes: visibleNodes }, resolved.components);
  // Chart and code warnings travel with the document's other warnings in the render result.
  doc.findings.push(...chartIssues.filter((x) => x.severity === "warning"));
  doc.findings.push(...codeIssues.filter((x) => x.severity === "warning"));
  const glossaryIssues = glossaryFindings(
    { ...doc, nodes: visibleNodes },
    { profile: profile.name, includeDrafts: profile.includeDrafts },
    resolved.components,
  );
  const blocking = [
    ...nestedLandscape,
    ...changelogIssues.filter((x) => x.severity === "error"),
    ...chartIssues.filter((x) => x.severity === "error"),
    ...codeIssues.filter((x) => x.severity === "error"),
    ...glossaryIssues.filter((x) => x.severity === "error"),
  ];
  if (blocking.length > 0) {
    emitResult(
      withWarnings(
        {
          schemaVersion: "1",
          status: "error",
          pdf: null,
          error: { summary: blocking[0]?.message ?? "", findings: blocking },
          profile,
        },
        doc,
      ),
      json,
    );
    process.exit(1);
  }
  // Effective style = template's declared style, with the external --style merged on top.
  const externalStyle = stylePath ? loadStyle(stylePath) : undefined;
  const styleConfig = mergeStyle(resolved.style, externalStyle);

  const diagramSkinBase = stylePath ? path.dirname(stylePath) : assetsDir;
  const rendered = await renderToFile(
    doc,
    resolved,
    styleConfig,
    assetsDir,
    outPdf,
    diagramSkinBase,
    { profile: profile.name, includeDrafts: profile.includeDrafts },
  );
  // Open todos and client drafts are warnings here (errors in lint); the PDF is still produced.
  const gate = [
    ...visibilityFindings(doc, profile, {
      checkTodos: true,
      severity: "warning",
      components: resolved.components,
    }),
    ...linkFindings({ ...doc, nodes: visibleNodes }, profile.name, resolved.components),
    ...tableFindings({ ...doc, nodes: visibleNodes }, resolved.components),
    ...changelogIssues.filter((x) => x.severity !== "error"),
    ...glossaryIssues.filter((x) => x.severity !== "error"),
  ];
  const contract: RenderContract =
    gate.length > 0 ? { ...rendered, warnings: [...(rendered.warnings ?? []), ...gate] } : rendered;
  emitResult({ ...contract, profile }, json);
  if (contract.status === "error") process.exit(1);
}

function emitError(
  message: string,
  json: boolean,
  doc: ParsedDocument,
  profile: ProfileInfo,
): void {
  emitResult(
    withWarnings(
      {
        schemaVersion: "1",
        status: "error",
        pdf: null,
        error: {
          summary: message,
          findings: [{ severity: "error", component: "template", message }],
        },
        profile,
      },
      doc,
    ),
    json,
  );
}

function emitResult(contract: RenderContract, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
    return;
  }
  if (contract.profile) console.error(formatProfileLine(contract.profile));
  if (contract.status === "ok") {
    console.log(`\u2713 PDF written to ${contract.pdf}`);
  } else {
    console.error(`\u2717 ${contract.error?.summary}`);
    for (const f of contract.error?.findings ?? []) console.error(`  ${formatFinding(f)}`);
  }
  for (const w of contract.warnings ?? []) console.error(`  ${formatFinding(w)}`);
}
