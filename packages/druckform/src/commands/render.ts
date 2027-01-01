import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DiagramError } from "../diagram/diagram-error.js";
import { prerenderDiagrams } from "../diagram/pre-render.js";
import type { DiagramThemeDirs } from "../diagram/types.js";
import { MissingToolError } from "../engine/tool-error.js";
import { localKitWarning, usedKits } from "../kit/install/installed.js";
import { composeDocument } from "../latex/composer.js";
import { documentSettings } from "../latex/document-settings.js";
import { mapErrors, summarizeFinding } from "../latex/error-mapper.js";
import { ContainmentError, OutputError, runTectonic } from "../latex/tectonic.js";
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
import { filterVisible, invalidAudienceDefaults } from "../parse/visibility.js";
import { visibilityFindings } from "../parse/visibility-findings.js";
import { findProjectFile } from "../project/project.js";
import {
  ApprovalError,
  ensureKitsApproved,
  ensureProjectApproved,
  terminalAsker,
} from "../sandbox/approvals.js";
import { Sandbox } from "../sandbox/sandbox.js";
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
import { type Catalog, loadCatalog } from "../template/catalog.js";
import { formatFinding } from "./finding-format.js";
import {
  formatProfileLine,
  readRootFrontmatter,
  resolveProfile,
  tryResolveProfile,
} from "./profile.js";
import { resolveErrorFinding, resolveForDocument } from "./resolve-document.js";
import { partFindings, unknownComponentFindings } from "./unknown-components.js";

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
  themeDirs: DiagramThemeDirs,
  visibility?: Visibility,
): Promise<RenderContract> {
  return withWarnings(
    await renderToFileInner(doc, resolved, styleConfig, assetsDir, outPdf, themeDirs, visibility),
    doc,
  );
}

async function renderToFileInner(
  doc: ParsedDocument,
  resolved: ResolvedTemplate,
  styleConfig: StyleConfig,
  assetsDir: string,
  outPdf: string,
  themeDirs: DiagramThemeDirs,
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
    let diagramMap: Awaited<ReturnType<typeof prerenderDiagrams>>;
    try {
      diagramMap = await prerenderDiagrams(visibleDoc, styleConfig, workDir, themeDirs);
    } catch (err) {
      if (!(err instanceof DiagramError)) throw err;
      return {
        schemaVersion: "1",
        status: "error",
        pdf: null,
        error: {
          summary: err.message,
          findings: [{ severity: "error", component: err.component, message: err.message }],
        },
      };
    }
    let tex: string;
    let sourceMap: import("../sdk/types.js").SourceMap;
    let readable: Set<string>;
    try {
      ({ tex, sourceMap, readable } = composeDocument(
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
    let tectonic: ReturnType<typeof runTectonic>;
    try {
      tectonic = runTectonic(texPath, outPdf, doc.rootFile, [...readable]);
    } catch (err) {
      if (
        !(
          err instanceof MissingToolError ||
          err instanceof OutputError ||
          err instanceof ContainmentError
        )
      ) {
        throw err;
      }
      return {
        schemaVersion: "1",
        status: "error",
        pdf: null,
        error: {
          summary: err.message,
          findings: [{ severity: "error", component: "document", message: err.message }],
        },
      };
    }
    const { ok, log, texLog, logPath, contained } = tectonic;
    if (ok) {
      return { schemaVersion: "1", status: "ok", pdf: outPdf };
    }
    const findings = mapErrors(
      log,
      sourceMap,
      doc.rootFile ? path.dirname(doc.rootFile) : undefined,
      texLog,
    );
    const summary = summarizeFinding(findings);
    // A template that hands LaTeX a path of its own (not through ctx.asset) fails only here.
    if (contained)
      findings.push({ severity: "warning", component: "document", message: CONTAINED_HINT });
    return {
      schemaVersion: "1",
      status: "error",
      pdf: null,
      error: { summary, findings },
      ...(logPath !== undefined && { log: logPath }),
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

/** Added to a contained render that LaTeX failed: a file it could not read is a likely cause. */
const CONTAINED_HINT =
  "LaTeX ran contained: it can read only the document's images and files from ctx.asset.";

export async function renderCommand(
  templateArg: string | undefined,
  stylePath: string | undefined,
  inFile: string,
  assetsDir: string,
  outPdf: string,
  json: boolean,
  options: {
    profile?: string;
    includeDrafts?: boolean;
    /** TEST ONLY: folders of kits to load in place. Never set from the command line. */
    kitDirs?: string[];
  } = {},
): Promise<void> {
  const projectFrom = path.dirname(path.resolve(inFile));
  // Looked up before anything can fail, so every contract names the project.
  const project = findProjectFile(projectFrom);
  const emit = (contract: RenderContract): void =>
    emitResult({ ...contract, ...(project && { project }) }, json);

  let doc: ParsedDocument;
  try {
    doc = parseDocument(inFile);
  } catch (err) {
    if (!(err instanceof DocumentError)) throw err;
    // The root file's frontmatter still decides the profile, so the contract reports it.
    const profile = tryResolveProfile(options, readRootFrontmatter(inFile));
    const finding = documentErrorToFinding(err);
    emit({
      schemaVersion: "1",
      status: "error",
      pdf: null,
      error: { summary: err.message, findings: [finding] },
      ...(profile && { profile }),
    });
    process.exit(1);
  }

  let profile: ProfileInfo;
  try {
    profile = resolveProfile(options, doc.frontmatter);
  } catch (err) {
    if (!(err instanceof DocumentError)) throw err;
    emit(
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
    );
    process.exit(1);
  }

  let catalog: Catalog;
  try {
    catalog = loadCatalog({ ...options, projectFrom });
  } catch (err) {
    emit(errorContract(resolveErrorFinding(err), doc, profile));
    process.exit(1);
  }
  try {
    // Every kit the project lists counts as used: listing it is the declaration of use.
    const asker = terminalAsker();
    if (catalog.project) await ensureProjectApproved(catalog.project, asker);
    await ensureKitsApproved([...catalog.kits.values()], asker);
  } catch (err) {
    if (!(err instanceof ApprovalError)) throw err;
    emit(errorContract(resolveErrorFinding(err), doc, profile));
    process.exit(1);
  }
  // Each owner's code runs with the permissions it declares; the processes end with the command.
  const sandbox = Sandbox.fromCatalog(catalog, "granted", projectFrom);
  try {
    const result = await resolveForDocument(doc, templateArg, catalog, sandbox, stylePath);
    if ("error" in result) {
      emit(errorContract(result.error, doc, profile));
      process.exit(1);
    }
    const { resolved, external } = result;
    doc.findings.push(...resolved.warnings, ...installedKitFindings(resolved, catalog));
    // An invalid audience in a component's defaults would leave its content visible.
    const badDefaults = invalidAudienceDefaults(resolved.components);
    if (badDefaults.length > 0) {
      emit(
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
      );
      process.exit(1);
    }
    const settingsErrors = documentSettings(
      applyFrontmatterDefaults(resolved.frontmatter, doc.frontmatter),
    ).errors;
    if (settingsErrors.length > 0) {
      emit(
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
      );
      process.exit(1);
    }
    const visibility: Visibility = { profile: profile.name, includeDrafts: profile.includeDrafts };
    const visibleNodes = filterVisible(doc.nodes, visibility, resolved.components);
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
      visibility,
      resolved.components,
    );
    const scope = { resolved, catalog, ...(doc.rootFile ? { rootFile: doc.rootFile } : {}) };
    const blocking = [
      ...nestedLandscape,
      ...changelogIssues.filter((x) => x.severity === "error"),
      ...chartIssues.filter((x) => x.severity === "error"),
      ...codeIssues.filter((x) => x.severity === "error"),
      ...glossaryIssues.filter((x) => x.severity === "error"),
      ...unknownComponentFindings(visibleNodes, scope, visibility),
      ...partFindings(visibleNodes, scope, visibility),
    ];
    if (blocking.length > 0) {
      emit(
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
      );
      process.exit(1);
    }
    // Effective style = the template's, with the project's and then --style merged on top.
    const styleConfig = mergeStyle(resolved.style, external.style);

    const rendered = await renderToFile(
      doc,
      resolved,
      styleConfig,
      assetsDir,
      outPdf,
      external.themeDirs(assetsDir),
      visibility,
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
      gate.length > 0
        ? { ...rendered, warnings: [...(rendered.warnings ?? []), ...gate] }
        : rendered;
    emit({ ...contract, profile });
    if (contract.status === "error") process.exit(1);
  } finally {
    sandbox.close();
  }
}

/**
 * The warnings of the kits the document uses, and one local warning for those installed from
 * outside druckform when LaTeX runs uncontained.
 */
function installedKitFindings(resolved: ResolvedTemplate, catalog: Catalog): Finding[] {
  const used = usedKits(resolved, catalog.kits);
  const warning = (message: string): Finding => ({
    severity: "warning",
    component: "document",
    message,
  });
  const findings = used.flatMap((kit) => (kit.warnings ?? []).map(warning));
  const local =
    process.env.DRUCKFORM_LATEX_CONTAINMENT === "landlock" ? undefined : localKitWarning(used);
  if (local !== undefined) findings.push(warning(local));
  return findings;
}

function errorContract(
  finding: Finding,
  doc: ParsedDocument,
  profile: ProfileInfo,
): RenderContract {
  return withWarnings(
    {
      schemaVersion: "1",
      status: "error",
      pdf: null,
      error: {
        summary: finding.message,
        findings: [finding],
      },
      profile,
    },
    doc,
  );
}

function emitResult(contract: RenderContract, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
    return;
  }
  if (contract.project) console.error(`project: ${contract.project}`);
  if (contract.profile) console.error(formatProfileLine(contract.profile));
  if (contract.status === "ok") {
    console.log(`\u2713 PDF written to ${contract.pdf}`);
  } else {
    console.error(`\u2717 ${contract.error?.summary}`);
    for (const f of contract.error?.findings ?? []) console.error(`  ${formatFinding(f)}`);
    if (contract.log) console.error(`Log: ${contract.log}`);
  }
  for (const w of contract.warnings ?? []) console.error(`  ${formatFinding(w)}`);
}
