import type { ZodObject, ZodRawShape } from "zod";
import type { Permissions } from "../sandbox/permissions.js";

// ── Findings & contract shapes ──────────────────────────────────────────────

/** Bump when the component authoring contract changes shape. */
export const COMPONENT_CONTRACT_VERSION = "4";

export interface Finding {
  severity: "error" | "warning";
  component: string;
  message: string;
  line?: number;
  /** Source file, relative to the root document's directory. */
  file?: string;
}

/** Where a template comes from: druckform, the user's templates folder or a kit. */
export type TemplateOrigin = "bundled" | "user" | "kit";

export interface ContractError {
  summary: string;
  findings: Finding[];
}

export interface TemplatesContract {
  schemaVersion: "1";
  templates: Array<{
    name: string;
    extends: string | null;
    origin: TemplateOrigin;
    description?: string;
  }>;
  /** Set when the templates could not be loaded; `templates` is then empty. */
  error?: ContractError;
}

export interface KitsContract {
  schemaVersion: "1";
  kits: Array<{
    /** Package name; `use:` takes it or the short name. */
    name: string;
    /** Only for official kits: `x` for `@druckform/x-kit`. */
    shortName?: string;
    description?: string;
    /** Component names without a prefix. */
    components: string[];
    /** Addresses a document's `template:` takes. */
    templates: string[];
    /** The source the kit list gives (such as `^1.2.0` or `file:./kit.tgz`). */
    source: string;
    /** The version in the kit's package.json; null when it has none. */
    version: string | null;
    /** The cache folder of an installed kit; null for folder kits. */
    cachedAt: string | null;
    /** What the kit's code components ask to be allowed. */
    permissions: Permissions;
    /** True when the kit needs no approval: none asked for, or approved for its origin. */
    approved: boolean;
  }>;
  /** Kits the project takes from the user-wide list that are not installed there. */
  notes?: string[];
  /** Set when the kits or templates could not be loaded; `kits` is then empty. */
  error?: ContractError;
}

export interface ComponentsContract {
  schemaVersion: "1";
  template: string;
  components: Array<{
    name: string;
    description: string;
    params: Record<string, unknown>; // JSON Schema
    acceptsChildren: boolean;
    acceptsElement: boolean; // reads the BlockElement/DocumentLayout payload
    form: ComponentForm; // directive form the component fires in, or "part"
    contractVersion: string;
    example?: string;
    /** Reference type of the labels this component writes, e.g. "finding" (`ref:` / `meta.ref`). */
    ref?: string;
    source?: string; // raw component source text
    /** Param defaults this registration applies, e.g. an alias like `note: { extends: base.callout, defaults: { variant: info } }`. */
    defaults: Record<string, string>;
    /** Full name of the kit the component comes from; absent for template components. */
    kit?: string;
  }>;
  /** Set when the template or a kit could not be used; `components` is then empty. */
  error?: ContractError;
}

/** Visibility profile: which audience a render is for. */
export type Profile = "client" | "internal";

/** What the engine needs to decide whether a piece of content is shown. */
export interface Visibility {
  profile: Profile;
  includeDrafts: boolean;
}

/** A parsed YAML frontmatter value: scalars are strings, as written. */
export type FrontmatterValue = string | FrontmatterValue[] | { [key: string]: FrontmatterValue };

export type SettingSource = "flag" | "frontmatter" | "default";

/** The resolved profile and where each setting came from (reported in contracts). */
export interface ProfileInfo {
  name: Profile;
  source: SettingSource;
  includeDrafts: boolean;
  draftsSource: SettingSource;
}

export interface LintContract {
  schemaVersion: "1";
  ok: boolean;
  findings: Finding[];
  profile?: ProfileInfo;
  /** Absolute path of the project's druckform.yaml; absent outside a project. */
  project?: string;
}

export interface RenderContract {
  schemaVersion: "1";
  status: "ok" | "error";
  pdf: string | null;
  error?: ContractError;
  /** Path of the LaTeX log; only after a failure in LaTeX. */
  log?: string;
  warnings?: Finding[];
  profile?: ProfileInfo;
  /** Absolute path of the project's druckform.yaml; absent outside a project. */
  project?: string;
}

// ── Style ───────────────────────────────────────────────────────────────────

export type FontSpec = string | { name: string; options?: string };

/** Page geometry tokens. Compiled to a `\geometry{…}` call, not to a \druckX macro. */
export interface PageSpec {
  size?: "a4" | "letter";
  margin?: string;
  top?: string;
  bottom?: string;
  left?: string;
  right?: string;
}

export interface StyleTokens {
  colors: Record<string, string>; // name → #hex
  fonts: { main?: FontSpec; mono?: FontSpec };
  spacing: Record<string, string>; // name → css-length
  page: PageSpec;
}

export interface StyleConfig {
  $schema: string;
  tokens: {
    colors?: Record<string, string>;
    fonts?: { main?: FontSpec; mono?: FontSpec };
    spacing?: Record<string, string>;
    page?: PageSpec;
  };
  diagrams?: {
    mermaid?: {
      theme?: string;
      themeVariablesRef?: string;
      themeVariables?: Record<string, string>;
    };
    plantuml?: { skinRef?: string };
  };
}

// ── Render context ──────────────────────────────────────────────────────────

export interface GlossaryEntry {
  key: string;
  definition: string;
  /** Link target name of the entry (`druckgls:<i>`). */
  target: string;
  /** Label at the first non-plain use (`druckglsuse:<i>`); absent when every use is plain. */
  useLabel?: string;
}

export interface GlossaryView {
  /** A visible ::glossary exists. */
  hasGlossary: boolean;
  /** Headword for a term: `key` when given, else the plain text of the Markdown `content` (ctx.directiveContent), whitespace-collapsed. */
  keyOf(content: string, key?: string): string;
  /** Used and defined headwords, sorted. */
  entries: GlossaryEntry[];
  /** Used and defined entry for a headword. */
  lookup(key: string): GlossaryEntry | undefined;
  /** Records one use. `first` is true for the first non-plain use; `label` is set on that use when the entry has a useLabel. */
  use(key: string, plain: boolean): { first: boolean; label?: string };
  /** True on the first call only: the first ::glossary owns the link targets. */
  claimTargets(): boolean;
}

export interface RenderCtx {
  /** Returns the LaTeX macro name for a style token, e.g. \accentcolor */
  token(name: string): string;
  /**
   * Returns the bare xcolor name of a colour token, e.g. "accent" → "druckAccent"
   * (no backslash). Use it where a colour *name* is needed: tcolorbox keys
   * (`colback=`), `\\rowcolor{}`, `\\arrayrulecolor{}`, mixes like `druckAccent!20`.
   * Throws when `name` is not a colour token of the resolved style.
   */
  color(name: string): string;
  style: StyleTokens;
  /** Document frontmatter values (with template-schema defaults applied), e.g. title/author. */
  frontmatter: Record<string, string>;
  /**
   * Structured frontmatter (template defaults applied): lists and maps are kept,
   * scalars stay as written. `frontmatter` holds only the scalar view.
   */
  frontmatterData: Record<string, FrontmatterValue>;
  /** The visibility profile this render targets. */
  profile: Profile;
  /** Whether draft content is included in this render. */
  includeDrafts: boolean;
  /** Absolute root dir of the template that defines the calling component. */
  templateDir: string;
  /**
   * Resolve a template-bundled asset to an absolute path. SVG refs are converted
   * to PDF. Use the returned path directly in \includegraphics — it reaches
   * tectonic's temp workdir without copying.
   */
  asset(ref: string): string;
  /**
   * Resolve a heading target (`id`, `#id`, `file.md`, `file.md#id`) to its LaTeX
   * label, relative to the file being rendered. Returns undefined when it does not resolve.
   */
  resolveSection(target: string): string | undefined;
  /**
   * The LaTeX label for `id`, namespaced by this component's reference type
   * (`<type>:<sanitised id>`). Throws when the component declares no reference type.
   */
  label(id: string): string;
  /** Reference types a `:ref` may name in this template, alphabetically. */
  refTypes: readonly string[];
  /** For an inline directive: its raw, unrendered `[content]` (`""` when absent). */
  directiveContent?: string;
  /** Glossary terms used and defined in this render; one instance per render. */
  glossary: GlossaryView;
  /** For an inline directive: true in heading text, table header cells, table captions and link text. */
  plainContext?: boolean;
  /**
   * What this component's code may use in this run: what its process was started with.
   * Bundled components get every flag and no `env`. A component can print a placeholder
   * instead of failing when it lacks one.
   */
  permissions: Permissions;
}

// ── Components ──────────────────────────────────────────────────────────────

// Typed payload for built-in block-level element components. Supplied by the
// Markdown emitter; user components leave the 4th render arg undefined.
export interface TableAttrs {
  /** Pre-rendered inline LaTeX. */
  caption?: string;
  /** Raw id. */
  id?: string;
  /** Only present when valid. */
  widths?: number[];
  classes: string[];
}

/** How a code block is printed: marked lines, line numbers, number of the first line. */
export interface CodeOptions {
  highlight: number[];
  numbers: boolean;
  firstLine: number;
}

export type BlockElement =
  | {
      kind: "table";
      alignments: Array<"left" | "center" | "right" | null>;
      header: string[]; // each cell is pre-rendered inline LaTeX
      rows: string[][]; // each cell is pre-rendered inline LaTeX
      attrs: TableAttrs;
    }
  | {
      kind: "codeblock";
      /** The language as written (first word of the fence info), or null. */
      language: string | null;
      /** The code as written. */
      code: string;
      /** Body for fvextra's Verbatim (commandchars=\\\{\}): escaped, tokens as \druckCode{Group}{…}. */
      highlighted?: string;
      /** The resolved highlight.js language, when the code is coloured. */
      lang?: string;
      attrs: CodeOptions;
    }
  | {
      kind: "list";
      ordered: boolean;
      start: number | null;
      items: Array<{ content: string; task: "checked" | "unchecked" | null }>;
    }
  | { kind: "heading"; level: number; id?: string } // content via `children`
  | { kind: "blockquote" } // content via `children`
  | { kind: "image"; src: string; alt: string; title: string | null } // src = resolved path
  | { kind: "hr" };

/** Decimal separator of a document's chart data and chart output. */
export type NumberFormat = "comma" | "point";

/** Column indices a chart draws from (into `ChartData.columns`). */
export interface ChartColumns {
  /** Categories, spokes, risk names or scatter x values. */
  x: number;
  /** Value columns (empty for risk-matrix). */
  y: number[];
  /** Scatter point labels. */
  label?: number;
  /** Risk-matrix short IDs. */
  id?: number;
  likelihood?: number;
  impact?: number;
}

// Typed payload for `chart` and its aliases, supplied by the composer after lint-level
// validation has passed: every value cell named by `cols` parses as a number.
export interface ChartData {
  kind: "chart-data";
  /** Header cells as written. */
  columns: string[];
  /** Data cells as written (parse numbers with `parseChartNumber(cell, dataFormat)`). */
  rows: string[][];
  /** Typeset header cells: inline Markdown for a table body, escaped text for CSV. */
  headerLatex: string[];
  /** Typeset data cells, same rule as `headerLatex`. */
  cellLatex: string[][];
  /** How printed numbers look (axes, labels): the document's `numberformat`. */
  numberFormat: NumberFormat;
  /** How the data cells are written: the chart's `numberformat` attribute, else the document's. */
  dataFormat: NumberFormat;
  /** Document language (frontmatter `lang`), when set. */
  lang?: string;
  /** The data rendered by `block:table`, for `show-data`. */
  tableLatex: string;
  cols: ChartColumns;
}

// Typed payload for the built-in `document` shell component. Supplied by the
// composer; the document component owns everything after the engine-core
// packages and chooses the documentclass value.
export interface DocumentLayout {
  kind: "document";
  documentclass: string; // class name the composer emits (default "article")
  stylePreamble: string; // compiled style (raw LaTeX)
  componentPreamble: string; // deduped component preambles (raw LaTeX); excludes `document`
  frontmatter: Record<string, string>; // {} in Phase 2; populated in Phase 3
  /** The rendered parts of the template by name (raw LaTeX). Reading a missing one throws. */
  parts: Record<string, string>;
}

export type Component<TSchema extends ZodObject<ZodRawShape>> = (
  // rollup-plugin-dts re-exports z.infer<T> as `infer<T>` (keyword collision) — use _output directly
  params: TSchema["_output"],
  children: string,
  ctx: RenderCtx,
  element?: BlockElement | DocumentLayout | ChartData,
) => string;

/**
 * How a component is used: as a directive of one of three forms, or as a `part` that only
 * the page layout (`document`) places.
 */
export type ComponentForm = "inline" | "leaf" | "container" | "part";

export interface ComponentMeta {
  name: string;
  description: string;
  acceptsChildren: boolean;
  /** Defaults to "container". A "part" has no params and takes no content. */
  form?: ComponentForm;
  example?: string;
  /** Token names this component reads from ctx.token() — for static validation */
  requiredTokens?: string[];
  /**
   * Set by a `chart` implementation: it accepts the engine's `ChartData` payload as its
   * 4th render argument. A component reached as `chart` without it is an error.
   */
  chartData?: boolean;
  /**
   * The engine reads the file this directive names and typesets it with `block:codeblock`
   * (the base `code` component). Its own `render` is not called for `::code`.
   */
  codeData?: boolean;
  /**
   * Reference type of the labels this component writes (`ctx.label`), e.g. "fig".
   * `:ref[id]{kind=<type>}` points at them.
   */
  ref?: string;
}

/** What zod reports about a rejected value, as plain data that can cross a process boundary. */
export type SchemaIssues = Array<{
  code: string;
  expected?: string;
  message: string;
  path: PropertyKey[];
}>;

/** Questions about a component's params that do not need its zod schema in this process. */
export interface SchemaChecks {
  /** The params a document can write, or undefined unless the schema is a plain object (through pipe/readonly). */
  paramNames(): string[] | undefined;
  /** Why `param` rejects `value` ([]: accepted), or undefined when that can't be told (throws, async). */
  issues(param: string, value: unknown): SchemaIssues | undefined;
  /** Whether a document must write the param, or undefined when that can't be told. */
  required(param: string): boolean | undefined;
  /** Validates and transforms params; throws an Error with zod's message. */
  parse(params: unknown): unknown;
}

export interface ComponentDef {
  meta: ComponentMeta;
  /** Absent for components running in a restricted process; use `checks` instead. */
  schema?: ZodObject<ZodRawShape>;
  checks: SchemaChecks;
  /** JSON Schema derived from zod schema, for contract output */
  jsonSchema: Record<string, unknown>;
  render: (
    params: unknown,
    children: string,
    ctx: RenderCtx,
    element?: BlockElement | DocumentLayout | ChartData,
  ) => string;
  /** All token names this component requires (from params + meta.requiredTokens) */
  requiredTokens: Set<string>;
  /** LaTeX preamble block this component needs injected once before \begin{document} */
  preamble?: string;
}

// ── Templates ───────────────────────────────────────────────────────────────

export interface ComponentOverrideSpec {
  source?: string; // path to .ts or .component.yaml (relative to template dir)
  extends?: string; // "parentTemplate.componentName" — type-a partial override only
  defaults?: Record<string, string>;
  /** Overrides the underlying component's meta.description in the components contract. */
  description?: string;
  /** Overrides the underlying component's meta.example in the components contract. */
  example?: string;
}

/** Per-field frontmatter declaration (validated like component params). */
export type FrontmatterSpec = Record<
  string,
  { type?: "string" | "list"; required?: boolean; default?: string }
>;

export interface TemplateConfig {
  name: string;
  description?: string;
  extends?: string;
  /** Inline default style; merged down the extends chain and under any external override. */
  style?: StyleConfig;
  /** Frontmatter fields this template accepts; merged down the extends chain. */
  frontmatter?: FrontmatterSpec;
  components: Record<string, ComponentOverrideSpec | null>;
  /**
   * Redraws components of kits: kit name → the kit's own component name → `source`
   * and/or `defaults`. Has no effect while the kit is not active.
   */
  overrides?: Record<string, Record<string, ComponentOverrideSpec>>;
}

export interface ResolvedComponentEntry {
  def: ComponentDef;
  defaults: Record<string, string>; // merged param defaults from inheritance chain
  sourcePath: string; // absolute path to the component's source file
  templateDir: string; // absolute root dir of the template that defines this component
  /** Registration override for meta.description, e.g. an alias's own blurb. */
  description?: string;
  /** Registration override for meta.example, e.g. an alias's own copy-pasteable snippet. */
  example?: string;
  /** Effective reference type: the component's own `meta.ref`, else that of the definition it replaces. */
  refType?: string;
  /** The definition this component replaced when a template overrode it with its own `source`. */
  replaces?: ComponentDef;
  /** When `replaces` was reached through an alias: the param defaults that alias set itself. */
  replacedAliasDefaults?: Record<string, string>;
  /** Full name of the kit that registers this component, also when a template overrides it; absent for template components. */
  kit?: string;
}

export interface ResolvedTemplate {
  name: string;
  description?: string;
  origin: TemplateOrigin;
  extendsChain: string[];
  /** Style merged down the extends chain (root → leaf). */
  style?: StyleConfig;
  /** Frontmatter schema merged down the extends chain (root → leaf). */
  frontmatter?: FrontmatterSpec;
  components: Record<string, ResolvedComponentEntry>;
  /** Every component's `refType`, plus the engine's own `fig`, `tab` and `section`; alphabetical. */
  refTypes: string[];
  /** The active kits, in `use` order. */
  kits: Array<{ name: string; prefix?: string }>;
  /** Problems that do not stop a render, e.g. two kits with different defaults for a token. */
  warnings: Finding[];
}

// ── AST ─────────────────────────────────────────────────────────────────────

export interface ComponentBlock {
  name: string;
  params: Record<string, string>;
  children: ASTNode[];
  sourceLine: number;
  form: "leaf" | "container";
  /** Absolute path of the file this block came from; absent for string input. */
  sourceFile?: string;
  /** For the reserved `raw` directive: verbatim body (not markdown-parsed). */
  rawBody?: string;
}

export type ASTNode =
  | { type: "text"; content: string; sourceLine: number; sourceFile?: string }
  | { type: "component"; block: ComponentBlock };

export interface ParsedDocument {
  nodes: ASTNode[];
  frontmatter: Record<string, string>;
  /** Structured frontmatter (lists/maps kept); absent for hand-built documents. */
  frontmatterData?: Record<string, FrontmatterValue>;
  /** Absolute path of the root document; absent for string input. */
  rootFile?: string;
  /** Absolute, unique paths of all files read, root first. */
  files: string[];
  findings: Finding[];
}

// ── LaTeX source map ─────────────────────────────────────────────────────────

export interface SourceMapEntry {
  componentName: string;
  /** Line in the source .md; absent for the page layout, its parts and the preambles. */
  sourceLine?: number;
  sourceFile?: string; // absolute path of that .md, when known
}

export type SourceMap = Map<number, SourceMapEntry>; // .tex line number → source
