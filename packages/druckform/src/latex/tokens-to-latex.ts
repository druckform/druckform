import fs from "node:fs";
import path from "node:path";
import type { Token } from "markdown-it";
import { codeOptions, INLINE_LANG_RE, parseFenceInfo } from "../code/attrs.js";
import { highlightBlock, highlightInline } from "../code/highlight.js";
import { resolveLanguage } from "../code/languages.js";
import { isPart, partInTextMessage } from "../component/part.js";
import {
  assertValidAudience,
  isHidden,
  isTodoDirective,
  stripEngineAttrs,
  visibilityParams,
} from "../parse/visibility.js";
import { resolveAssetPath } from "../sdk/asset-path.js";
import { escapeTeX } from "../sdk/tex.js";
import type {
  BlockElement,
  RenderCtx,
  ResolvedComponentEntry,
  ResolvedTemplate,
  TableAttrs,
} from "../sdk/types.js";
import { type Resolution, takeExplicitId } from "./heading-index.js";
import { markdown } from "./md-to-latex.js";
import { attrLineContent, readTableAttrs } from "./table-attrs.js";

export interface EmitOpts {
  template: ResolvedTemplate;
  ctx: RenderCtx;
  /** Context for one component (its own template folder and assets); `ctx` when absent. */
  ctxFor?: (entry: ResolvedComponentEntry) => RenderCtx;
  assetsRoot: string;
  /** Collects the paths this text puts into the LaTeX, for the Tectonic sandbox. */
  readable?: Set<string>;
  /** Absolute path of the file the text came from, when it is not the root. */
  sourceFile?: string;
  /** Directory of the root document; relative refs in other files rebase onto it. */
  rootDir?: string;
  /** Labels for this text's headings, consumed in order; absent or exhausted means no label. */
  headingLabels?: string[];
  /** Resolves an internal link target (`#id`, `file.md`, `file.md#id`) to a heading label. */
  resolve?: (target: string) => Resolution;
  /** Append a page reference after each resolved internal link. */
  xrefPage?: boolean;
  /** @internal set while rendering heading text, where a page reference would leak into the TOC and running heads */
  inHeading?: boolean;
  /** @internal set in heading text, table header cells and table captions: inline directives get `plainContext` */
  plainTerms?: boolean;
  /** @internal per-call cursor into headingLabels */
  _headingCursor?: { next: number };
}

const ALIGN: Record<string, "left" | "center" | "right"> = {
  "text-align:left": "left",
  "text-align:center": "center",
  "text-align:right": "right",
};

// Escape characters that break hyperref's \href first argument.
function escapeUrl(url: string): string {
  return url.replace(/[\\{}%#&]/g, (c) => `\\${c}`);
}

/** Internal iff the href has no scheme and is a `#anchor` or a path ending in `.md`. */
export function classifyLink(href: string): "external" | "internal" {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return "external";
  if (href.startsWith("#")) return "internal";
  const pathPart = href.split("#")[0] ?? "";
  return /\.md$/i.test(pathPart) ? "internal" : "external";
}

// A relative image ref in an included file is relative to that file; the asset
// root is the root document's directory, so shift the ref by the difference.
function rebaseRef(ref: string, opts: EmitOpts): string {
  if (!opts.sourceFile || !opts.rootDir) return ref;
  if (ref === "" || path.isAbsolute(ref) || /^[a-z][a-z0-9+.-]*:/i.test(ref)) return ref;
  const rel = path.relative(opts.rootDir, path.dirname(opts.sourceFile));
  return rel === "" ? ref : path.join(rel, ref);
}

export function tokensToLatex(tokens: Token[], opts: EmitOpts): string {
  return renderBlocks(tokens, 0, tokens.length, { ...opts, _headingCursor: { next: 0 } }).trim();
}

function block(opts: EmitOpts, name: string, children: string, element: BlockElement): string {
  const entry = opts.template.components[name];
  if (!entry) {
    throw new Error(
      `Template '${opts.template.name}' is missing built-in component '${name}'. Templates must extend 'base'.`,
    );
  }
  return entry.def.render({}, children, (opts.ctxFor ?? (() => opts.ctx))(entry), element);
}

/**
 * The codeblock element for a fence: language and attributes from the info string, the
 * code highlighted when the language is known. Bad attributes fall back to defaults;
 * findings stop a render with errors before it gets here.
 */
export function codeBlockElement(info: string, content: string): BlockElement {
  const { language, attrs } = parseFenceInfo(info);
  const code = content.replace(/\n$/, "");
  const lineCount = code === "" ? 0 : code.split("\n").length;
  const { options } = codeOptions(attrs, {
    kind: "fence",
    lineCount,
    firstLine: 1,
    hasLines: false,
  });
  const resolved = language === null ? undefined : resolveLanguage(language);
  const lang = resolved === "plain" ? undefined : resolved;
  return {
    kind: "codeblock",
    language,
    code,
    highlighted: highlightBlock(code, lang),
    ...(lang !== undefined && { lang }),
    attrs: options,
  };
}

// Index of the token whose nesting closes the container opened at `start`.
function matchClose(tokens: Token[], start: number): number {
  let depth = 0;
  for (let i = start; i < tokens.length; i++) {
    depth += tokens[i]?.nesting ?? 0;
    if (depth === 0) return i;
  }
  throw new Error("unbalanced markdown-it token stream");
}

function renderBlocks(tokens: Token[], start: number, end: number, opts: EmitOpts): string {
  const out: string[] = [];
  let i = start;
  while (i < end) {
    const t = tokens[i];
    if (!t) break;
    switch (t.type) {
      case "paragraph_open": {
        out.push(renderInline(tokens[i + 1], opts));
        i += 3; // open, inline, close
        break;
      }
      case "heading_open": {
        const level = Number(t.tag.slice(1));
        const inline = tokens[i + 1];
        if (inline) takeExplicitId(inline);
        const children = renderInline(inline, { ...opts, inHeading: true, plainTerms: true });
        const cursor = opts._headingCursor ?? { next: 0 };
        opts._headingCursor = cursor;
        const id = opts.headingLabels?.[cursor.next];
        cursor.next++;
        const heading = block(opts, "block:heading", children, {
          kind: "heading",
          level,
          ...(id !== undefined && { id }),
        });
        // Figures stay within their section (see \\druckSectionBarrier in the engine core).
        out.push(level === 1 ? `\\druckSectionBarrier\n${heading}` : heading);
        i += 3;
        break;
      }
      case "hr": {
        out.push(block(opts, "block:hr", "", { kind: "hr" }));
        i += 1;
        break;
      }
      case "blockquote_open": {
        const close = matchClose(tokens, i);
        const inner = renderBlocks(tokens, i + 1, close, opts);
        out.push(block(opts, "block:blockquote", inner, { kind: "blockquote" }));
        i = close + 1;
        break;
      }
      case "bullet_list_open":
      case "ordered_list_open": {
        const close = matchClose(tokens, i);
        const ordered = t.type === "ordered_list_open";
        const startAttr = t.attrGet?.("start");
        const items: Array<{ content: string; task: "checked" | "unchecked" | null }> = [];
        let j = i + 1;
        while (j < close) {
          if (tokens[j]?.type === "list_item_open") {
            const itemClose = matchClose(tokens, j);
            let content = renderBlocks(tokens, j + 1, itemClose, opts).trim();
            let task: "checked" | "unchecked" | null = null;
            const m = /^\[([ xX])\]\s+/.exec(content);
            if (m) {
              task = m[1] === " " ? "unchecked" : "checked";
              content = content.slice(m[0].length);
            }
            items.push({ content, task });
            j = itemClose + 1;
          } else {
            j++;
          }
        }
        out.push(
          block(opts, "block:list", "", {
            kind: "list",
            ordered,
            start: startAttr ? Number(startAttr) : null,
            items,
          }),
        );
        i = close + 1;
        break;
      }
      case "table_open": {
        const close = matchClose(tokens, i);
        let last = close;
        let raw: string | undefined;
        if (tokens[close + 1]?.type === "paragraph_open") {
          raw = attrLineContent(tokens[close + 2]?.content ?? "");
          if (raw !== undefined) last = close + 3;
        }
        out.push(renderTable(tokens, i, close, opts, raw));
        i = last + 1;
        break;
      }
      case "fence":
      case "code_block": {
        out.push(block(opts, "block:codeblock", "", codeBlockElement(t.info ?? "", t.content)));
        i += 1;
        break;
      }
      case "html_block": {
        out.push(escapeTeX(t.content));
        i += 1;
        break;
      }
      default:
        i += 1;
    }
  }
  return out.join("\n\n");
}

function renderTable(
  tokens: Token[],
  open: number,
  close: number,
  opts: EmitOpts,
  rawAttrs?: string,
): string {
  const alignments: Array<"left" | "center" | "right" | null> = [];
  const header: string[] = [];
  const rows: string[][] = [];
  let inHead = false;
  let current: string[] | null = null;

  for (let i = open + 1; i < close; i++) {
    const t = tokens[i];
    if (!t) continue;
    if (t.type === "thead_open") inHead = true;
    else if (t.type === "thead_close") inHead = false;
    else if (t.type === "tr_open") current = [];
    else if (t.type === "tr_close") {
      if (current) {
        if (inHead) header.push(...current);
        else rows.push(current);
      }
      current = null;
    } else if (t.type === "th_open" || t.type === "td_open") {
      const cell = renderInline(tokens[i + 1], inHead ? { ...opts, plainTerms: true } : opts);
      current?.push(cell);
      if (inHead) {
        const style = t.attrGet?.("style") ?? "";
        alignments.push(ALIGN[style] ?? null);
      }
      i += 1; // skip the inline token we just consumed
    }
  }
  let attrs: TableAttrs = { classes: [] };
  if (rawAttrs !== undefined) {
    attrs = readTableAttrs(rawAttrs, alignments.length).attrs;
    if (attrs.caption !== undefined) {
      const inline = markdown.parseInline(attrs.caption, {})[0];
      attrs.caption = renderInline(inline, { ...opts, plainTerms: true });
    }
  }
  return block(opts, "block:table", "", { kind: "table", alignments, header, rows, attrs });
}

/** An attribute as text, "" when absent. markdown-it also allows numeric values. */
export function textAttr(token: Token, name: string): string {
  return String(token.attrGet(name) ?? "");
}

/** Inline LaTeX of one inline token (a table cell, a caption). */
export function renderInline(token: Token | undefined, opts: EmitOpts): string {
  if (!token?.children) return token ? escapeTeX(token.content) : "";
  return renderInlineChildren(token.children, opts);
}

function renderInlineChildren(children: Token[], opts: EmitOpts): string {
  let out = "";
  const closers: string[] = [];
  // Link text is a plain context: a term there is neither marked nor linked.
  let linkDepth = 0;
  // Characters of the next text token already consumed as a `{.lang}` group.
  let consumed = 0;
  for (let k = 0; k < children.length; k++) {
    const c = children[k] as Token;
    const skip = consumed;
    consumed = 0;
    switch (c.type) {
      case "directive_inline": {
        const name = (c.meta as { name?: string } | undefined)?.name ?? "";
        const params = (c.meta as { params?: Record<string, string> } | undefined)?.params ?? {};
        assertValidAudience(params);
        const { components } = opts.template;
        // Hidden inline content never reaches LaTeX (headings, table cells included).
        // Engine attributes from the component's defaults (an alias's) count too.
        if (
          isHidden(visibilityParams(name, params, components), {
            profile: opts.ctx.profile,
            includeDrafts: opts.ctx.includeDrafts,
          })
        ) {
          break;
        }
        // Todos are internal working notes: never reach a client render, under any alias.
        if (
          opts.ctx.profile === "client" &&
          (isTodoDirective(name, components) || isTodoDirective(name, components, "todo-summary"))
        ) {
          break;
        }
        if (name === "raw") {
          out +=
            params.format === "latex" ? ((c.meta as { rawContent?: string }).rawContent ?? "") : "";
          break;
        }
        const entry = components[name];
        if (entry && isPart(entry.def)) throw new Error(partInTextMessage(name));
        // Todo content is copied into the .tdo file, which cannot hold labels or links.
        const plain =
          opts.plainTerms === true || linkDepth > 0 || isTodoDirective(name, components);
        const inner = c.children
          ? renderInlineChildren(c.children, { ...opts, plainTerms: plain })
          : "";
        if (entry?.def.meta.form !== "inline") {
          throw new Error(
            `Unknown inline component ':${name}' — no registered component with form "inline" in template '${opts.template.name}'.`,
          );
        }
        // Merge registration defaults before explicit params, mirroring
        // composer.ts's block-level render path — an inline alias (e.g. of
        // badge/footnote/ref) must honour its own defaults too.
        const mergedParams = stripEngineAttrs({ ...entry.defaults, ...params });
        const content = (c.meta as { content?: string } | undefined)?.content ?? "";
        out += entry.def.render(mergedParams, inner, {
          ...(opts.ctxFor ? opts.ctxFor(entry) : opts.ctx),
          directiveContent: content,
          ...(plain && { plainContext: true }),
        });
        break;
      }
      case "text":
        out += escapeTeX(c.content.slice(skip));
        break;
      case "softbreak":
        out += " ";
        break;
      case "hardbreak":
        out += "\\\\\n";
        break;
      case "code_inline": {
        const next = children[k + 1];
        const group = next?.type === "text" ? INLINE_LANG_RE.exec(next.content) : null;
        if (group) consumed = group[0].length;
        if (opts.inHeading || opts.plainTerms) {
          // Plain contexts (headings, captions, header cells): no colour commands, which
          // would also reach bookmarks and running heads.
          out += `\\texttt{${escapeTeX(c.content)}}`;
          break;
        }
        const resolved = group ? resolveLanguage(group[1] ?? "") : undefined;
        const lang = resolved === "plain" ? undefined : resolved;
        out += `\\druckInlineCode{${highlightInline(c.content, lang)}}`;
        break;
      }
      case "strong_open":
        out += "\\textbf{";
        break;
      case "strong_close":
        out += "}";
        break;
      case "em_open":
        out += "\\textit{";
        break;
      case "em_close":
        out += "}";
        break;
      case "s_open":
        out += "\\sout{";
        break;
      case "s_close":
        out += "}";
        break;
      case "link_open": {
        linkDepth++;
        const href = textAttr(c, "href");
        if (classifyLink(href) === "external") {
          out += `\\href{${escapeUrl(href)}}{`;
          closers.push("}");
          break;
        }
        const res = opts.resolve?.(href);
        if (res?.ok) {
          out += `\\hyperref[${res.label}]{`;
          closers.push(
            opts.xrefPage && !opts.inHeading
              ? `} (\\druckPageRefText~\\pageref{${res.label}})`
              : "}",
          );
        } else {
          closers.push("");
        }
        break;
      }
      case "link_close":
        linkDepth = Math.max(0, linkDepth - 1);
        out += closers.pop() ?? "";
        break;
      case "image": {
        const ref = rebaseRef(textAttr(c, "src"), opts);
        let src = ref;
        try {
          src = resolveAssetPath(opts.assetsRoot, ref);
          // Only a file: an empty or folder src would let LaTeX read a whole folder.
          if (fs.statSync(src, { throwIfNoEntry: false })?.isFile()) opts.readable?.add(src);
        } catch {
          src = ref;
        }
        out += block(opts, "block:image", "", {
          kind: "image",
          src,
          alt: c.content,
          title: textAttr(c, "title") || null,
        });
        break;
      }
      case "html_inline":
        out += escapeTeX(c.content);
        break;
      default:
        break;
    }
  }
  return out;
}
