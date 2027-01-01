import os from "node:os";
import path from "node:path";
import { readChartSource } from "../chart/source.js";
import { chartDataFormat, resolveChartColumns } from "../chart/validate.js";
import { chartWords } from "../chart/words.js";
import { CODE_PREAMBLE } from "../code/preamble.js";
import { codeFileElement } from "../code/source.js";
import { isPart, partInTextMessage } from "../component/part.js";
import { DocumentError } from "../parse/document-error.js";
import { applyFrontmatterDataDefaults, applyFrontmatterDefaults } from "../parse/frontmatter.js";
import { loadGlossary } from "../parse/glossary.js";
import { collectTermUses, countGlossaries, glossaryKey } from "../parse/glossary-usage.js";
import {
  isHidden,
  isTodoDirective,
  stripEngineAttrs,
  visibilityParams,
} from "../parse/visibility.js";
import { ALL_PERMISSIONS } from "../sandbox/permissions.js";
import { createAssetResolver } from "../sdk/asset-resolver.js";
import { escapeTeX, sanitizeLabelId } from "../sdk/tex.js";
import type {
  ASTNode,
  ChartData,
  ComponentBlock,
  DocumentLayout,
  ParsedDocument,
  RenderCtx,
  ResolvedComponentEntry,
  ResolvedTemplate,
  SourceMap,
  SourceMapEntry,
  StyleConfig,
  Visibility,
} from "../sdk/types.js";
import { colorName, compileStyle, tokenMacro } from "../style/compiler.js";
import { missingRefType } from "../template/ref-type.js";
import { copiesOf } from "./child-lines.js";
import {
  documentSettings,
  engineCore,
  numberingPreamble,
  pdfMetadata,
} from "./document-settings.js";
import { buildGlossaryView, emptyGlossaryView } from "./glossary-view.js";
import { buildHeadingIndex } from "./heading-index.js";
import { markdown, mdToLatex } from "./md-to-latex.js";
import { type EmitOpts, renderInline } from "./tokens-to-latex.js";

interface ComposeResult {
  tex: string;
  sourceMap: SourceMap;
  /** Every file and folder the LaTeX refers to, which Tectonic may read under containment. */
  readable: Set<string>;
}

// Engine-core packages — always injected by the composer, never overrideable.
// They are correctness requirements of the rendered output, not layout choices:
//   fontspec (style fonts) · xcolor (style colors) · graphicx (images) ·
//   geometry (page size/margins) · hyperref (links) · ulem (strikethrough) ·
//   placeins (figures stay within their section).
export const ENGINE_CORE = [
  "\\usepackage{fontspec}",
  "\\usepackage{xcolor}",
  "\\usepackage{graphicx}",
  // Loaded bare, with no options: the style preamble applies page setup via
  // \geometry{…} afterwards, so a document shell can also call \geometry
  // without triggering "Option clash for package geometry".
  "\\usepackage{geometry}",
  "\\usepackage{hyperref}",
  // Links work but print no box; a shell may \\hypersetup{colorlinks,…} to colour them.
  "\\hypersetup{hidelinks}",
  "\\usepackage[normalem]{ulem}",
  "\\usepackage{placeins}",
  // Emitted before every level-1 heading: figures (captioned charts too) stay within
  // their section. A no-op inside boxes (\\FloatBarrier is not allowed there); a shell
  // may \\renewcommand it to empty to let figures float freely.
  "\\newcommand{\\druckSectionBarrier}{\\ifinner\\else\\FloatBarrier\\fi}",
  // Default max heights for diagrams/images so tall graphics never overflow the
  // page. A document shell may \\renewcommand either to tune the cap.
  "\\newcommand{\\druckDiagramMaxHeight}{0.82\\textheight}",
  "\\newcommand{\\druckImageMaxHeight}{0.82\\textheight}",
  // Runs at the start of every :::landscape block. A document shell may \\renewcommand it.
  "\\newcommand{\\druckLandscapeHook}{}",
  // Prefix of the page reference after an internal link (frontmatter xref-page).
  "\\newcommand{\\druckPageRefText}{p.}",
].join("\n");

// Sentinel the `document` shell component emits where the body belongs. The
// composer renders the shell first (independent of the body), locates this
// marker to derive the source-map offset, then substitutes the rendered body.
const BODY_MARKER = "DRUCKFORM_BODY";

/** The caller must pass a tree already filtered with `filterVisible`; internal/draft blocks render transparently. */
export function composeDocument(
  doc: ParsedDocument,
  template: ResolvedTemplate,
  styleConfig: StyleConfig,
  diagramMap: Map<string, { pdfPath: string; maxHeight?: string }>, // fence text → rendered pdf + optional per-diagram height
  assetsRoot: string,
  workDir: string = os.tmpdir(),
  visibility: Visibility = { profile: "client", includeDrafts: false },
): ComposeResult {
  const sourceMap: SourceMap = new Map();
  // Directory images and errors are reported relative to; unknown for string input.
  const rootDir = doc.rootFile ? path.dirname(doc.rootFile) : undefined;

  const frontmatter = applyFrontmatterDefaults(template.frontmatter, doc.frontmatter ?? {});

  const frontmatterData = applyFrontmatterDataDefaults(
    template.frontmatter,
    doc.frontmatterData ?? {},
  );

  // One view per render: first-use state is shared by every term. Loader
  // findings are ignored here; render already stopped on glossary errors.
  const glossary =
    rootDir !== undefined
      ? buildGlossaryView({
          definitions: loadGlossary(frontmatterData, rootDir).definitions,
          uses: collectTermUses(doc, visibility, template.components),
          hasGlossary: countGlossaries(doc.nodes, template.components) > 0,
          keyOf: glossaryKey,
          ...(frontmatter.lang !== undefined && { lang: frontmatter.lang }),
        })
      : emptyGlossaryView();

  const baseCtx = {
    token: (name: string) => tokenMacro(name),
    color: (name: string) => colorName(name, styleConfig.tokens.colors ?? {}),
    style: {
      colors: styleConfig.tokens.colors ?? {},
      fonts: styleConfig.tokens.fonts ?? {},
      spacing: styleConfig.tokens.spacing ?? {},
      page: styleConfig.tokens.page ?? {},
    },
    frontmatter,
    frontmatterData,
    profile: visibility.profile,
    includeDrafts: visibility.includeDrafts,
    glossary,
    permissions: { ...ALL_PERMISSIONS, env: [] },
  };

  // Converted-SVG memo cache, shared across every component in this render.
  const svgCache = new Map<string, string>();
  const readable = new Set<string>();
  const headings = buildHeadingIndex(doc.nodes, doc.files ?? [], doc.rootFile);
  /** A `resolveSection` for targets written in `file` (the root file when undefined). */
  function sectionResolver(file: string | undefined): (target: string) => string | undefined {
    return (target) => {
      const r = headings.resolve(file ?? doc.rootFile, target);
      return r.ok ? r.label : undefined;
    };
  }
  function ctxFor(entry: ResolvedComponentEntry, file?: string): RenderCtx {
    return {
      ...baseCtx,
      resolveSection: sectionResolver(file),
      templateDir: entry.templateDir,
      label: (id: string) => {
        if (entry.refType === undefined) {
          throw new Error(
            `Component '${entry.def.meta.name}' cannot write a label: ${missingRefType(entry)}.`,
          );
        }
        return `${entry.refType}:${sanitizeLabelId(id)}`;
      },
      refTypes: template.refTypes,
      asset: createAssetResolver({
        templateDir: entry.templateDir,
        workDir,
        cache: svgCache,
        readable,
      }),
    };
  }

  const stylePreamble = compileStyle(styleConfig);

  // Collect preamble blocks from all template components (deduplicated),
  // EXCLUDING the `document` shell — it is the preamble owner, not a contributor.
  const preambleBlocks = new Set<string>();
  for (const [name, entry] of Object.entries(template.components)) {
    if (name === "document") continue;
    if (entry.def.preamble) preambleBlocks.add(entry.def.preamble.trim());
  }
  // The engine's code macros come first, so inline code and ::code also work under a
  // block:codeblock override; a component preamble may \\renewcommand them.
  const componentPreamble = [CODE_PREAMBLE, ...preambleBlocks].join("\n");

  // Render the document shell through the (overrideable) `document` component.
  const docEntry = template.components.document;
  if (!docEntry) {
    throw new Error(
      `Template '${template.name}' is missing the built-in 'document' shell component. Templates must extend 'base'.`,
    );
  }
  // Every part is rendered once; the page layout decides where it goes.
  const parts = Object.fromEntries(
    Object.entries(template.components)
      .filter(([, entry]) => isPart(entry.def))
      .map(([name, entry]) => {
        const latex = entry.def.render({}, "", ctxFor(entry));
        // A component in TypeScript can return anything.
        if (typeof latex !== "string") {
          throw new Error(`The part '${name}' must return text; return "" to print nothing.`);
        }
        if (latex.includes(BODY_MARKER)) {
          throw new Error(
            `The part '${name}' must not contain ${BODY_MARKER}: only the page layout places the text of the document.`,
          );
        }
        return [name, latex];
      }),
  );
  const documentclass = "article"; // Phase 3: overridable via params/frontmatter
  const layout: DocumentLayout = {
    kind: "document",
    documentclass,
    stylePreamble,
    componentPreamble,
    frontmatter,
    parts,
  };
  const shellCtx = ctxFor(docEntry);
  const shell = docEntry.def.render({}, "", shellCtx, layout);

  // Composer-owned head (documentclass + engine core) precedes the shell output.
  const settings = documentSettings(frontmatter);
  if (settings.errors.length > 0)
    throw new Error(settings.errors[0] ?? "invalid document settings");
  const numbering = numberingPreamble(settings.sectionNumbering);
  const metadata = pdfMetadata(frontmatter);
  const head = `\\documentclass{${documentclass}}\n${engineCore(settings.babel)}${numbering ? `\n${numbering}` : ""}${metadata ? `\n${metadata}` : ""}`;
  const full = `${head}\n${shell}`;
  const markerIdx = full.indexOf(BODY_MARKER);
  if (markerIdx < 0) {
    throw new Error(
      `The 'document' component must include the body marker (${BODY_MARKER}). ` +
        `Declarative shells use {{body}}; TS shells emit "${BODY_MARKER}".`,
    );
  }
  // Number of complete lines preceding the body line, used to align the source map.
  const PREAMBLE_LINES = full.slice(0, markerIdx).split("\n").length - 1;

  let lineCounter = 0;

  function trackLines(
    content: string,
    componentName: string,
    sourceLine: number,
    sourceFile?: string,
  ): void {
    const newLines = content.split("\n");
    for (let i = 0; i < newLines.length; i++) {
      lineCounter++;
      sourceMap.set(lineCounter + PREAMBLE_LINES, {
        componentName,
        sourceLine,
        ...(sourceFile ? { sourceFile } : {}),
      });
    }
  }

  /**
   * Tracks the lines of a component. `children` is what it got as content, already tracked
   * from the line after `before` on: these entries move to where the component printed it.
   */
  function trackComponent(
    latex: string,
    children: string,
    before: number,
    block: ComponentBlock,
  ): void {
    const first = before + PREAMBLE_LINES + 1;
    const inside: Array<{ offset: number; entry: SourceMapEntry }> = [];
    for (let offset = 0; offset < lineCounter - before; offset++) {
      const entry = sourceMap.get(first + offset);
      if (entry) inside.push({ offset, entry });
      sourceMap.delete(first + offset);
    }
    lineCounter = before;
    trackLines(latex, block.name, block.sourceLine, block.sourceFile);
    for (const line of copiesOf(latex, children)) {
      for (const { offset, entry } of inside) sourceMap.set(first + line + offset, entry);
    }
  }

  function renderNodes(nodes: ASTNode[]): string {
    return nodes
      .map((node) => {
        const before = lineCounter;
        const latex = renderNode(node);
        // Also counts the empty line of a node that prints nothing and tracks no line.
        lineCounter = before + latex.split("\n").length;
        return latex;
      })
      .join("\n");
  }

  function renderNode(node: ASTNode): string {
    if (node.type === "text") {
      // Replace diagram fences with unique placeholders before mdToLatex,
      // so that mdToLatex cannot escape backslashes/braces in the LaTeX commands.
      let text = node.content;
      const placeholders = new Map<string, string>();
      let idx = 0;
      // Longer when the text itself contains it, which must be printed as written.
      let stem = "DRUCKFORMDIAGRAM";
      while (text.includes(stem)) stem += "X";
      for (const [fence, { pdfPath, maxHeight }] of diagramMap) {
        // Placeholder must survive mdToLatex's escapeTeX untouched: letters and
        // digits only (no `_` — escapeTeX turns `_` into `\_`, which would break
        // the post-pass replaceAll below). The `END` terminator keeps no index a
        // prefix of another (e.g. "...1END" never matches inside "...10END").
        const placeholder = `${stem}${idx++}END`;
        const heightArg = maxHeight ?? "\\druckDiagramMaxHeight";
        placeholders.set(
          placeholder,
          `\\begin{center}\\includegraphics[width=\\linewidth,height=${heightArg},keepaspectratio]{${pdfPath}}\\end{center}`,
        );
        // Blank lines keep the placeholder a paragraph of its own, so a following
        // `---`/`===` cannot turn it into a setext heading the index never saw.
        text = text.replaceAll(fence, `\n\n${placeholder}\n\n`);
      }
      // mdToLatex escapes user text; the placeholder is letters+digits only, so it
      // passes through escapeTeX unaltered and the replaceAll below matches.
      let latex = mdToLatex(text, {
        template,
        ctx: { ...shellCtx, resolveSection: sectionResolver(node.sourceFile) },
        ctxFor: (entry) => ctxFor(entry, node.sourceFile),
        assetsRoot,
        readable,
        headingLabels: headings.labelsFor(node),
        resolve: (t: string) => headings.resolve(node.sourceFile ?? doc.rootFile, t),
        xrefPage: frontmatter["xref-page"] === "true",
        ...(node.sourceFile ? { sourceFile: node.sourceFile } : {}),
        ...(rootDir ? { rootDir } : {}),
      });
      // Replace placeholders with actual LaTeX after escaping
      for (const [placeholder, latexCmd] of placeholders) {
        latex = latex.replaceAll(placeholder, () => latexCmd);
      }
      trackLines(latex, "text", node.sourceLine, node.sourceFile);
      return latex;
    }

    // Component node
    const { block } = node;
    const blockFile =
      rootDir !== undefined && block.sourceFile !== undefined
        ? path.relative(rootDir, block.sourceFile).split(path.sep).join("/")
        : undefined;
    if (block.name === "document" || block.name.startsWith("block:")) {
      throw new DocumentError(
        `Component '${block.name}' is renderer-internal and cannot be used as a ::: block ` +
          `(line ${block.sourceLine})`,
        blockFile,
        block.sourceLine,
      );
    }
    // Defence in depth: the render path filters first, but a hidden block (by its
    // own attributes or its component's defaults) never renders, filtered or not.
    if (
      isHidden(
        visibilityParams(block.name, block.params, template.components),
        visibility,
        block.name,
      )
    ) {
      return "";
    }
    // Todos are engine-managed working notes: never in a client render, in any
    // form and under any alias; todo-summary is empty there too.
    if (
      visibility.profile === "client" &&
      (isTodoDirective(block.name, template.components) ||
        isTodoDirective(block.name, template.components, "todo-summary"))
    ) {
      return "";
    }
    // An include is only a container for the included file's nodes.
    // `internal` and `draft` blocks are visibility markers: transparent once the
    // render path has filtered the tree (a hidden one never reaches here).
    if (block.name === "include" || block.name === "internal") {
      return renderNodes(block.children);
    }
    if (block.name === "draft") {
      const before = lineCounter;
      const children = renderNodes(block.children);
      const note = block.params.note?.trim();
      const todo = template.components.todo;
      if (note && todo && visibility.profile === "internal" && visibility.includeDrafts) {
        const marker = todo.def.render(
          { ...todo.defaults, who: "draft" },
          escapeTeX(note),
          ctxFor(todo, block.sourceFile),
        );
        const latex = `${marker}\n\n${children}`;
        trackComponent(latex, children, before, block);
        return latex;
      }
      return children;
    }
    if (block.name === "raw") {
      const latex = block.params.format === "latex" ? (block.rawBody ?? "") : "";
      trackLines(latex, "raw", block.sourceLine, block.sourceFile);
      return latex;
    }

    const entry = template.components[block.name];
    if (!entry) {
      throw new DocumentError(
        `Unknown component '${block.name}' at line ${block.sourceLine}`,
        blockFile,
        block.sourceLine,
      );
    }

    if (isPart(entry.def)) {
      throw new DocumentError(partInTextMessage(block.name), blockFile, block.sourceLine);
    }

    // A chart's body is its data, handed over as a payload instead of rendered children.
    const isChart =
      entry.def.meta.chartData === true &&
      isTodoDirective(block.name, template.components, "chart");

    const before = lineCounter;
    const childLatex = isChart ? "" : renderNodes(block.children);

    // Merge defaults with explicit params; engine attributes (from either) never reach components.
    const mergedParams = stripEngineAttrs({ ...entry.defaults, ...block.params });

    // `::code{src=…}` is typeset by block:codeblock, like a fence.
    const isCode =
      entry.def.meta.codeData === true && isTodoDirective(block.name, template.components, "code");
    const codeblock = isCode ? template.components["block:codeblock"] : undefined;

    // Validate and render
    const latex = codeblock
      ? codeblock.def.render(
          {},
          "",
          ctxFor(codeblock, block.sourceFile),
          codeFileElement(block, mergedParams, rootDir ?? process.cwd()),
        )
      : entry.def.render(
          mergedParams,
          childLatex,
          ctxFor(entry, block.sourceFile),
          isChart ? chartData(block, mergedParams, entry, blockFile) : undefined,
        );

    trackComponent(latex, childLatex, before, block);
    return latex;
  }

  /**
   * The payload for a chart block. Lint and render validated the data before composing,
   * so an error here only comes from a caller that skipped those checks.
   */
  function chartData(
    block: ComponentBlock,
    params: Record<string, string>,
    entry: ResolvedComponentEntry,
    blockFile: string | undefined,
  ): ChartData {
    const src = readChartSource(block, params, rootDir ?? process.cwd());
    if ("error" in src) throw new DocumentError(src.error, blockFile, src.line);
    const lang = frontmatter.lang || undefined;
    const cols = resolveChartColumns(params, src, chartWords(lang));
    if ("error" in cols) throw new DocumentError(cols.error, blockFile, block.sourceLine);
    const ctx = ctxFor(entry, block.sourceFile);
    const opts: EmitOpts = {
      template,
      ctx,
      ctxFor: (e) => ctxFor(e, block.sourceFile),
      assetsRoot,
      readable,
      ...(block.sourceFile ? { sourceFile: block.sourceFile } : {}),
      ...(rootDir ? { rootDir } : {}),
    };
    // Table cells are inline Markdown; CSV is plain text.
    const typeset = (cell: string, header: boolean): string =>
      src.origin === "table"
        ? renderInline(
            markdown.parseInline(cell, {})[0],
            header ? { ...opts, plainTerms: true } : opts,
          )
        : escapeTeX(cell);
    const headerLatex = src.columns.map((c) => typeset(c, true));
    const cellLatex = src.rows.map((row) => row.map((c) => typeset(c, false)));
    const numeric = new Set([...cols.y, cols.likelihood, cols.impact]);
    const table = template.components["block:table"];
    const tableLatex = table
      ? table.def.render({}, "", ctxFor(table, block.sourceFile), {
          kind: "table",
          alignments: src.columns.map((_, i) => (numeric.has(i) ? "right" : "left")),
          header: headerLatex,
          rows: cellLatex,
          attrs: { classes: [] },
        })
      : "";
    return {
      kind: "chart-data",
      columns: src.columns,
      rows: src.rows,
      headerLatex,
      cellLatex,
      numberFormat: settings.numberFormat,
      dataFormat: chartDataFormat(params, settings.numberFormat),
      ...(lang !== undefined && { lang }),
      tableLatex,
      cols,
    };
  }

  const body = renderNodes(doc.nodes);
  // Functions as replacements: in a string, `$$` or `$'` would have a meaning.
  const tex = full.replace(BODY_MARKER, () => body);

  // Everything around the body comes from the page layout, its parts or a preamble.
  const bodyEnd = PREAMBLE_LINES + body.split("\n").length;
  const lineCount = tex.split("\n").length;
  for (let line = 1; line <= lineCount; line++) {
    if (line <= PREAMBLE_LINES || line > bodyEnd) {
      sourceMap.set(line, { componentName: "document" });
    }
  }

  return { tex, sourceMap, readable };
}
