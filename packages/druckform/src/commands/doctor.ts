import fs from "node:fs";
import path from "node:path";
import { compareDefs } from "../component/compat.js";
import { DOCUMENT_SLOTS } from "../component/declarative.js";
import { isMissingPartMessage, isPart } from "../component/part.js";
import { installedKits } from "../kit/install/installed.js";
import { findLatexImage, type ProcRunner, realRunner } from "../kit/latex-image.js";
import { findKit, type KitEntry } from "../kit/loader.js";
import { KitClashError, OwnEntryClashError, withoutPrefix } from "../kit/merge.js";
import { readOverrides } from "../kit/overrides.js";
import { type KitUse, parseUseOption } from "../kit/use.js";
import { emptyGlossaryView } from "../latex/glossary-view.js";
import { DocumentError } from "../parse/document-error.js";
import { applyFrontmatterDataDefaults, applyFrontmatterDefaults } from "../parse/frontmatter.js";
import { RESERVED_DIRECTIVES } from "../parse/parser.js";
import { assertValidAudience, ENGINE_ATTRS } from "../parse/visibility.js";
import { loadYaml } from "../parse/yaml.js";
import { ProjectClashError } from "../project/components.js";
import type { Project } from "../project/project.js";
import { ApprovalError, kitsNeedingApproval, needsApproval } from "../sandbox/approvals.js";
import { ALL_PERMISSIONS } from "../sandbox/permissions.js";
import { Sandbox } from "../sandbox/sandbox.js";
import type {
  DocumentLayout,
  Finding,
  FrontmatterSpec,
  LintContract,
  RenderCtx,
  ResolvedComponentEntry,
  ResolvedTemplate,
  StyleConfig,
} from "../sdk/types.js";
import { colorName } from "../style/compiler.js";
import { mergeStyle } from "../style/merge.js";
import { type Catalog, loadCatalog } from "../template/catalog.js";
import { discoverComponents } from "../template/discover.js";
import type { TemplateEntry } from "../template/loader.js";
import { missingRefType } from "../template/ref-type.js";
import { linearize, resolveTemplate } from "../template/resolver.js";
import { loadExternalStyle } from "./external-style.js";
import { resolveErrorFinding } from "./resolve-document.js";

interface DeclYaml {
  name: string;
  params?: Record<string, { type?: string }>;
  slots?: { children?: boolean };
  emits?: string;
}

/**
 * Blanks out `//` and block comments so the source heuristics below match real
 * code only. They are plain regexes over the file text, so without this a
 * `ctx.token("...")`-shaped example *inside a comment* reports the component as
 * using an undeclared token — a false positive that has cost real debugging
 * time, and one that pushes authors into wording comments around the linter.
 *
 * String and template-literal contents are skipped so a `//` inside a URL or a
 * LaTeX fragment does not swallow the rest of the line. Comment bodies are
 * replaced with spaces rather than removed, keeping every offset intact.
 * Over-stripping would only ever *miss* a warning; the previous behaviour
 * invented them.
 */
function blankComments(src: string): string {
  const out = src.split("");
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      i++;
      while (i < src.length) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === quote) break;
        i++;
      }
      i++;
    } else if (c === "/" && next === "/") {
      while (i < src.length && src[i] !== "\n") out[i++] = " ";
    } else if (c === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      while (i < stop) {
        if (out[i] !== "\n") out[i] = " ";
        i++;
      }
    } else {
      i++;
    }
  }
  return out.join("");
}

function checkDeclarativeSlots(resolved: ResolvedTemplate, findings: Finding[]): void {
  for (const [name, entry] of Object.entries(resolved.components)) {
    const ext = entry.sourcePath.toLowerCase();
    if (!ext.endsWith(".yaml") && !ext.endsWith(".yml")) continue;
    const spec = loadYaml(fs.readFileSync(entry.sourcePath, "utf8")) as DeclYaml;
    const emits = spec.emits ?? "";
    const params = new Set(Object.keys(spec.params ?? {}));
    const acceptsChildren = spec.slots?.children === true;
    for (const m of emits.matchAll(/\{\{([^{}]+)\}\}/g)) {
      const slot = (m[1] ?? "").trim();
      if (slot === "label" && !params.has("label")) {
        const problem =
          entry.refType === undefined
            ? missingRefType(entry)
            : params.has("id")
              ? undefined
              : "it has no param 'id' to build the label from";
        if (problem) {
          findings.push({
            severity: "error",
            component: name,
            message: `cannot fill '{{label}}': ${problem}`,
          });
        }
        continue;
      }
      const ok =
        params.has(slot) ||
        (slot === "children" && acceptsChildren) ||
        slot.startsWith("fm.") ||
        (name === "document" && (DOCUMENT_SLOTS.has(slot) || slot.startsWith("part.")));
      if (!ok) {
        findings.push({
          severity: "error",
          component: name,
          message: `emits references unknown slot '{{${slot}}}' (no matching param/children/fm.*/document slot)`,
        });
      }
    }
  }
}

function checkTsSource(resolved: ResolvedTemplate, findings: Finding[]): void {
  for (const [name, entry] of Object.entries(resolved.components)) {
    if (!/\.(ts|js|mjs)$/i.test(entry.sourcePath)) continue;
    const src = blankComments(fs.readFileSync(entry.sourcePath, "utf8"));
    const used = new Set<string>();
    for (const m of src.matchAll(/(?:ctx\.(?:token|color)|tokenRef)\(\s*["']([^"']+)["']\s*\)/g)) {
      if (m[1]) used.add(m[1]);
    }
    for (const token of used) {
      if (!entry.def.requiredTokens.has(token)) {
        findings.push({
          severity: "warning",
          component: name,
          message: `uses token '${token}' but does not declare it (add tokenRef("${token}") or meta.requiredTokens)`,
        });
      }
    }
    // Heuristic: interpolating a param without escaping (only a hint; low confidence).
    if (/\$\{\s*params\.\w+\s*\}/.test(src) && !/escapeTeX|Tex`/.test(src)) {
      findings.push({
        severity: "warning",
        component: name,
        message: "interpolates params.* without escapeTeX/Tex — verify user input is escaped",
      });
    }
  }
}

function checkHeadingOverride(resolved: ResolvedTemplate, findings: Finding[]): void {
  const entry = resolved.components["block:heading"];
  if (!entry) return;
  if (!/\.(ts|js|mjs)$/i.test(entry.sourcePath)) {
    findings.push({
      severity: "warning",
      component: "block:heading",
      message:
        "a declarative block:heading override cannot emit \\label{element.id}, so links to headings will not land — use a TypeScript override",
    });
    return;
  }
  const src = blankComments(fs.readFileSync(entry.sourcePath, "utf8"));
  if (/\??\.id\b/.test(src) || /\{[^}]*\bid\b[^}]*\}\s*=/.test(src)) return;
  findings.push({
    severity: "warning",
    component: "block:heading",
    message:
      "overrides block:heading but never reads element.id — emit \\label{element.id} so links to headings land",
  });
}

type Frontmatter = Pick<RenderCtx, "frontmatter" | "frontmatterData">;

/** The frontmatter of a document that writes only the required keys. */
function sampleFrontmatter(spec: FrontmatterSpec = {}): Frontmatter {
  const text = "Sample text";
  const required = Object.entries(spec).filter(([, f]) => f.required && f.default === undefined);
  return {
    frontmatter: applyFrontmatterDefaults(
      spec,
      Object.fromEntries(required.map(([key]) => [key, text])),
    ),
    frontmatterData: applyFrontmatterDataDefaults(
      spec,
      Object.fromEntries(required.map(([key, f]) => [key, f.type === "list" ? [text] : text])),
    ),
  };
}

/** One redrawn with another form still counts: `checkOverrideCompat` names that mistake. */
function wasPart({ def, replaces }: ResolvedComponentEntry): boolean {
  return isPart(replaces ?? def);
}

/**
 * Renders the page layout as in a document, with a marker for each part, and checks the
 * output. A layout that rejects the sample text gets the template's defaults only.
 */
function checkDocumentShell(
  resolved: ResolvedTemplate,
  style: StyleConfig,
  templates: Catalog["templates"],
  findings: Finding[],
): void {
  const entry = resolved.components.document;
  if (!entry) return;
  const names = Object.keys(resolved.components).filter((name) =>
    wasPart(resolved.components[name] as ResolvedComponentEntry),
  );
  // `END` keeps a marker from being the start of another one.
  const markers = Object.fromEntries(names.map((name, i) => [name, `DRUCKFORMPART${i}END`]));
  const ctx: Omit<RenderCtx, keyof Frontmatter> = {
    token: (n) => `\\druck${n.charAt(0).toUpperCase()}${n.slice(1)}`,
    color: (n) => colorName(n, style.tokens.colors ?? {}),
    style: { colors: {}, fonts: {}, spacing: {}, page: {} },
    profile: "client",
    includeDrafts: false,
    templateDir: entry.templateDir,
    asset: (ref) => path.join(entry.templateDir, ref),
    resolveSection: () => undefined,
    label: (id) => `probe:${id}`,
    refTypes: resolved.refTypes,
    glossary: emptyGlossaryView(),
    permissions: { ...ALL_PERMISSIONS, env: [] },
  };
  const layout: Omit<DocumentLayout, "frontmatter"> = {
    kind: "document",
    documentclass: "article",
    stylePreamble: "%STYLE",
    componentPreamble: "%COMPONENTS",
    parts: markers,
  };
  const render = (fm: Frontmatter): { out: string } | { error: string } => {
    try {
      const { frontmatter } = fm;
      return { out: entry.def.render({}, "", { ...ctx, ...fm }, { ...layout, frontmatter }) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  };
  let result = render(sampleFrontmatter(resolved.frontmatter));
  if ("error" in result && !isMissingPartMessage(result.error)) {
    result = render({
      frontmatter: applyFrontmatterDefaults(resolved.frontmatter, {}),
      frontmatterData: applyFrontmatterDataDefaults(resolved.frontmatter, {}),
    });
  }
  if ("error" in result) {
    const { error } = result;
    findings.push({
      severity: "error",
      component: "document",
      message: isMissingPartMessage(error)
        ? error
        : `the page layout 'document' can't be rendered: ${error}`,
    });
    return;
  }
  const { out } = result;
  if (!out.includes("DRUCKFORM_BODY")) {
    findings.push({
      severity: "error",
      component: "document",
      message:
        "document shell must emit the body marker DRUCKFORM_BODY (declarative: {{body}}); the composer substitutes the rendered body there",
    });
  }
  const placed = names.filter((name) => out.includes(markers[name] as string));
  checkPartsPlaced(resolved, templates, names, placed, findings);
}

/** How the template brings in the component `name` itself, if it does. */
function ownEntry(template: TemplateEntry, name: string): "file" | "alias" | undefined {
  const spec = template.config.components?.[name];
  if (spec?.source !== undefined || discoverComponents(template).has(name)) return "file";
  return spec?.extends !== undefined && spec.extends.split(".").at(-1) !== name
    ? "alias"
    : undefined;
}

/**
 * Whether the last template of `chain` has an entry `<name>: { extends: <template>.<name> }`
 * for another version than the one it inherits. Otherwise such an entry only changes texts.
 */
function extendsOtherVersion(
  chain: string[],
  templates: Catalog["templates"],
  name: string,
): boolean {
  const written = templates.get(chain.at(-1) ?? "")?.config.components?.[name]?.extends;
  const dot = written?.lastIndexOf(".") ?? -1;
  if (written === undefined || dot < 0) return false;
  const owner = written.slice(0, dot);
  const versionIn = (names: string[]) =>
    names
      .filter((t) => {
        const template = templates.get(t);
        return template !== undefined && ownEntry(template, name) !== undefined;
      })
      .at(-1);
  const named = chain.indexOf(templates.get(owner)?.config.name ?? owner);
  return versionIn(chain.slice(0, named + 1)) !== versionIn(chain.slice(0, -1));
}

/**
 * Reports the parts in `names` that the checked template defines or redraws itself and the
 * page layout doesn't place. Its author would otherwise see no effect and no message.
 */
function checkPartsPlaced(
  resolved: ResolvedTemplate,
  templates: Catalog["templates"],
  names: string[],
  placed: string[],
  findings: Finding[],
): void {
  const fileOf = (name: string) => resolved.components[name]?.sourcePath;
  const own = templates.get(resolved.name);
  if (!own) return;
  for (const name of names) {
    if (placed.includes(name)) continue;
    const entry = ownEntry(own, name);
    if (!entry && !extendsOtherVersion(resolved.extendsChain, templates, name)) continue;
    // Its file still prints if the layout places an alias of it.
    if (entry === "file" && placed.some((other) => fileOf(other) === fileOf(name))) continue;
    const places =
      placed.length > 0 ? `it places: ${[...placed].sort().join(", ")}` : "it places no parts";
    findings.push({
      severity: "error",
      component: name,
      message: `the page layout 'document' doesn't place the part '${name}'; ${places}. Correct the name of the part, or place it in the page layout.`,
    });
  }
}

// The engine core loads geometry bare so styles can apply page setup via
// \geometry{…}. A component loading it again WITH options triggers LaTeX's
// "Option clash for package geometry", which surfaces as an opaque compile
// failure with no hint about the cause — so name it here instead.
// Matches both a .ts source (where the literal is escaped, \\usepackage) and a
// declarative `emits:` block (single backslash); \usepackage or \RequirePackage;
// optional whitespace before the option group; and a comma-separated multi-package
// brace group (e.g. \usepackage[a4paper]{geometry,fancyhdr}).
export const GEOMETRY_CLASH =
  /\\{1,2}(?:usepackage|RequirePackage)\s*\[[^\]]*\]\s*\{[^}]*\bgeometry\b[^}]*\}/;

function checkGeometryClash(resolved: ResolvedTemplate, findings: Finding[]): void {
  for (const [name, entry] of Object.entries(resolved.components)) {
    let src: string;
    try {
      src = fs.readFileSync(entry.sourcePath, "utf8");
    } catch {
      continue;
    }
    if (GEOMETRY_CLASH.test(src)) {
      findings.push({
        severity: "error",
        component: name,
        message:
          "loads geometry with options (\\usepackage[...]{geometry}), which clashes " +
          "with the engine core's bare load — use \\geometry{...} instead, or set " +
          "tokens.page in the style",
      });
    }
  }
}

function checkReservedNames(resolved: ResolvedTemplate, findings: Finding[]): void {
  for (const name of Object.keys(resolved.components)) {
    if (RESERVED_DIRECTIVES.has(name)) {
      findings.push({
        severity: "error",
        component: name,
        message: `'${name}' is a reserved directive name and cannot be used for a component`,
      });
    }
  }
}

function checkEngineAttrParams(resolved: ResolvedTemplate, findings: Finding[]): void {
  for (const [name, entry] of Object.entries(resolved.components)) {
    const props = entry.def.jsonSchema?.properties;
    for (const attr of ENGINE_ATTRS) {
      if (typeof props === "object" && props !== null && attr in props) {
        findings.push({
          severity: "error",
          component: name,
          message: `param '${attr}' is reserved for the engine's visibility attributes and cannot be declared by a component`,
        });
      }
    }
    // Registration defaults may set engine attributes (e.g. an alias that is always
    // internal); an unknown audience there would silently show the content to all.
    try {
      assertValidAudience(entry.defaults);
    } catch (err) {
      if (!(err instanceof DocumentError)) throw err;
      findings.push({
        severity: "error",
        component: name,
        message: `defaults: ${err.message}`,
      });
    }
  }
}

function checkMeta(resolved: ResolvedTemplate, findings: Finding[]): void {
  for (const [name, entry] of Object.entries(resolved.components)) {
    if (!entry.def.meta?.name) {
      findings.push({
        severity: "error",
        component: name,
        message: "Component meta.name is missing",
      });
    }
    if (typeof entry.def.meta?.acceptsChildren !== "boolean") {
      findings.push({
        severity: "warning",
        component: name,
        message: "meta.acceptsChildren should be a boolean",
      });
    }
  }
}

/** A document written for a component must also work with an override of it. */
function checkOverrideCompat(resolved: ResolvedTemplate, findings: Finding[]): void {
  for (const [name, entry] of Object.entries(resolved.components)) {
    if (!entry.replaces) continue;
    const owner = entry.kit ? ` of kit '${entry.kit}'` : "";
    const problems = compareDefs(name, entry.replaces, entry.def, {
      defaults: entry.defaults,
      aliasDefaults: entry.replacedAliasDefaults ?? {},
    });
    for (const problem of problems) {
      findings.push({
        severity: "error",
        component: name,
        message: `the override does not accept everything the original component${owner} accepts: ${problem}`,
      });
    }
  }
}

/**
 * The available kits that templates in `chain` name in `extends: <kit>.<component>`.
 * A name that a template in the chain has too stands for that template.
 */
function aliasedKits(
  chain: string[],
  templates: Catalog["templates"],
  kits: Catalog["kits"],
): string[] {
  return chain.flatMap((template) =>
    Object.values(templates.get(template)?.config.components ?? {}).flatMap((spec) => {
      const dot = spec?.extends?.lastIndexOf(".") ?? -1;
      const owner = spec?.extends?.slice(0, Math.max(dot, 0));
      if (!owner || chain.includes(owner)) return [];
      return findKit(owner, kits)?.name ?? [];
    }),
  );
}

/**
 * The kits to check the template with: the available ones named in `overrides` or in
 * `extends: <kit>.<component>`. Warns about `overrides` for other kits; an alias of one is an
 * error when the template is resolved.
 */
function kitsToCheck(
  template: string,
  { templates, kits }: Catalog,
  findings: Finding[],
): string[] {
  const chain = linearize(template, templates);
  const written = chain.flatMap((name) => {
    const entry = templates.get(name);
    return entry ? readOverrides(entry.config, kits).map(({ kit }) => kit) : [];
  });
  const available = new Set(aliasedKits(chain, templates, kits));
  for (const name of new Set(written)) {
    const kit = findKit(name, kits);
    if (kit) {
      available.add(kit.name);
    } else {
      findings.push({
        severity: "warning",
        component: "overrides",
        message: `kit '${name}' is not available, so the overrides for it were not checked`,
      });
    }
  }
  return [...available];
}

interface DoctorOptions {
  use?: string;
  /** TEST ONLY: folders of kits to load in place. Never set from the command line. */
  kitDirs?: string[];
  cwd?: string;
  /** Runs the Docker calls; for tests. */
  run?: ProcRunner;
  env?: NodeJS.ProcessEnv;
}

/**
 * What a template is checked with: the catalog, the style of the project, if there is one, and
 * the sandbox every check loads components through.
 */
interface Context {
  catalog: Catalog;
  externalStyle?: StyleConfig;
  sandbox: Sandbox;
}

/** Doctor needs no approval: the project's code runs without permissions. */
function loadContext(opts: DoctorOptions): Context {
  const projectFrom = opts.cwd ?? process.cwd();
  const catalog = loadCatalog({ ...opts, projectFrom, noteMissingUserKits: true });
  const { style } = loadExternalStyle(undefined, catalog.project);
  const sandbox = Sandbox.fromCatalog(catalog, "none", projectFrom);
  return { catalog, ...(style ? { externalStyle: style } : {}), sandbox };
}

function resolveUsing(
  template: string,
  { catalog: { templates, kits, project }, externalStyle, sandbox }: Context,
  use: KitUse[],
): Promise<ResolvedTemplate> {
  return resolveTemplate(template, templates, {
    kits,
    use,
    ...(externalStyle ? { externalStyle } : {}),
    ...(project ? { project } : {}),
    sandbox,
  });
}

/**
 * Resolves the template with every kit in `names` active. Kits that clash with each
 * other or with the project need prefixes in a document. Each of them is then tried
 * without one in turn, because a prefix would hide the template's own entry for one of
 * its components. When the project clashes with each of them, all get a prefix.
 */
async function resolveWithKits(
  template: string,
  context: Context,
  names: string[],
): Promise<ResolvedTemplate> {
  const prefixed = names.map((kit, i) => ({ kit, prefix: `kit${i + 1}` }));
  try {
    return await resolveUsing(
      template,
      context,
      names.map((kit) => ({ kit })),
    );
  } catch (clash) {
    if (!(clash instanceof KitClashError || clash instanceof ProjectClashError)) throw clash;
    let resolved: ResolvedTemplate | undefined;
    let failure: unknown;
    for (const plain of names) {
      const use = prefixed.map((entry) => (entry.kit === plain ? { kit: plain } : entry));
      try {
        const result = await resolveUsing(template, context, use);
        resolved ??= result;
      } catch (err) {
        if (err instanceof OwnEntryClashError) throw err;
        failure ??= err;
      }
    }
    if (resolved) return resolved;
    if (failure instanceof ProjectClashError) return resolveUsing(template, context, prefixed);
    throw failure;
  }
}

function checkResolved(
  resolved: ResolvedTemplate,
  { externalStyle, catalog }: Context,
  findings: Finding[],
): void {
  checkReservedNames(resolved, findings);
  checkEngineAttrParams(resolved, findings);
  checkMeta(resolved, findings);
  checkDeclarativeSlots(resolved, findings);
  checkTsSource(resolved, findings);
  const style = mergeStyle(resolved.style, externalStyle);
  checkDocumentShell(resolved, style, catalog.templates, findings);
  checkGeometryClash(resolved, findings);
  checkHeadingOverride(resolved, findings);
  checkOverrideCompat(resolved, findings);
}

/** Findings, and the template they are about when it could be resolved. */
interface Check {
  findings: Finding[];
  resolved?: ResolvedTemplate;
}

/** What is wrong with the template together with the kits it overrides or activates. */
async function checkWithOwnKits(template: string, context: Context): Promise<Check> {
  const findings: Finding[] = [];
  try {
    const kits = kitsToCheck(template, context.catalog, findings);
    const resolved = await resolveWithKits(template, context, kits);
    checkResolved(resolved, context, findings);
    return { findings, resolved };
  } catch (err) {
    return { findings: [...findings, resolveErrorFinding(err)] };
  }
}

/** What is wrong with the template when a document uses exactly the kits in `use`. */
async function checkWithUse(template: string, use: string, context: Context): Promise<Check> {
  try {
    const resolved = await resolveUsing(template, context, parseUseOption(use));
    const findings = [...resolved.warnings];
    checkResolved(resolved, context, findings);
    return { findings, resolved };
  } catch (err) {
    return { findings: [resolveErrorFinding(err)] };
  }
}

/** Equal for one problem found in two checks, also when they give its kit different prefixes. */
function problemKey({ component, message }: Finding, resolved: ResolvedTemplate | undefined) {
  const kit = resolved?.components[component]?.kit;
  const ref = resolved?.kits.find((k) => k.name === kit);
  return JSON.stringify([kit, ref ? withoutPrefix(ref, component) : component, message]);
}

export async function doctorCommand(
  template: string,
  json: boolean,
  opts: DoctorOptions = {},
): Promise<void> {
  let context: Context;
  try {
    context = loadContext(opts);
  } catch (err) {
    return report(template, json, [resolveErrorFinding(err)]);
  }
  let findings: Finding[];
  try {
    const own = await checkWithOwnKits(template, context);
    findings = own.findings;
    if (opts.use !== undefined) {
      const seen = new Set(findings.map((f) => problemKey(f, own.resolved)));
      const more = await checkWithUse(template, opts.use, context);
      findings.push(...more.findings.filter((f) => !seen.has(problemKey(f, more.resolved))));
    }
  } finally {
    context.sandbox.close();
  }
  const approval = approvalFindings(context.catalog.project, [...context.catalog.kits.values()]);
  // A user-wide kit the project uses but this user has not installed: each user installs it.
  const missing = (context.catalog.notes ?? []).map(
    (message): Finding => ({ severity: "warning", component: "kit", message }),
  );
  const image = latexImageNotes(context.catalog.project, opts);
  report(
    template,
    json,
    [...findings, ...approval.problems],
    [...missing, ...approval.notes, ...image],
  );
}

/**
 * A note when the project's kits list LaTeX packages, Docker runs and the derived image for
 * them is missing. Makes no Docker call without packages.
 */
function latexImageNotes(project: Project | undefined, opts: DoctorOptions): Finding[] {
  if (!project) return [];
  let kits: KitEntry[];
  try {
    kits = installedKits(project).kits.filter((k) => k.install !== undefined);
  } catch {
    return [];
  }
  const run = opts.run ?? realRunner;
  const env = opts.env ?? process.env;
  if (kits.every((k) => k.latex.length === 0)) return [];
  const docker = run("docker", ["info"]);
  if (docker.error !== undefined || docker.status !== 0) return [];
  const { packages, image } = findLatexImage(kits, { env, run });
  if (packages.length === 0 || image !== undefined) return [];
  return [
    {
      severity: "warning",
      component: "kit",
      message:
        "The LaTeX packages of your kits are not prepared for Docker; Docker renders download them. Run druck kit install to prepare them.",
    },
  ];
}

/**
 * Whether the project's and the installed kits' permissions are approved. Not yet approved is a
 * note: it does not fail doctor, since CI and agents cannot approve. An unusable approvals file
 * is a problem.
 */
function approvalFindings(
  project: Project | undefined,
  kits: KitEntry[],
): { problems: Finding[]; notes: Finding[] } {
  const notes: Finding[] = [];
  try {
    if (project && needsApproval(project)) {
      notes.push({
        severity: "warning",
        component: "project",
        message: `The project's permissions are not approved yet, so its components ran without permissions. Run \`druck approve\` in a terminal in ${project.dir}.`,
      });
    }
    for (const kit of kitsNeedingApproval(kits)) {
      notes.push({
        severity: "warning",
        component: "kit",
        message: `Kit '${kit.name}' from ${kit.install?.origin} is not approved yet, so its components ran without permissions. Run \`druck approve\` in a terminal.`,
      });
    }
  } catch (err) {
    if (!(err instanceof ApprovalError)) throw err;
    return {
      problems: [{ severity: "warning", component: "project", message: err.message }],
      notes: [],
    };
  }
  return { problems: [], notes };
}

/** `notes` are listed with the findings but do not make doctor fail. */
function report(template: string, json: boolean, findings: Finding[], notes: Finding[] = []): void {
  const all = [...findings, ...notes];
  const contract: LintContract = { schemaVersion: "1", ok: findings.length === 0, findings: all };
  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
  } else {
    if (contract.ok) console.log(`✓ Template '${template}' looks healthy.`);
    for (const f of all) console.error(`[${f.severity}] ${f.component}: ${f.message}`);
  }
  if (!contract.ok) process.exit(1);
}
