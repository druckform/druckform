import { attrLineContent } from "../latex/table-attrs.js";
import { parseDirectiveAttributes } from "../parse/directive-attrs.js";

import type { CodeOptions } from "../sdk/types.js";

export type { CodeOptions };

export interface CodeIssue {
  severity: "error" | "warning";
  message: string;
}

export const FENCE_ATTRS = ["highlight", "numbers", "start"] as const;
export const FILE_ATTRS = ["src", "lang", "lines", "highlight", "numbers"] as const;

/** A `{.lang}` group right after an inline code span. */
export const INLINE_LANG_RE = /^\{\.([A-Za-z0-9_+#-]+)\}/;

/**
 * Split a fence info string into its language (first word) and its `{…}` attributes.
 * A brace group counts only as the whole rest of the line (or the whole string), so
 * other tools' `title="x"` without braces is not read as attributes.
 */
export function parseFenceInfo(info: string): {
  language: string | null;
  attrs: Record<string, string>;
} {
  const s = info.trim();
  if (s === "") return { language: null, attrs: {} };
  if (s.startsWith("{")) {
    const inner = attrLineContent(s);
    const attrs = inner === undefined ? {} : parseDirectiveAttributes(inner);
    // Without a language, a group is ours only when every key is a fence attribute:
    // `{r}` and `{python echo=false}` are R Markdown / Quarto chunk headers, not attributes.
    const ours = Object.keys(attrs).every((k) => (FENCE_ATTRS as readonly string[]).includes(k));
    return { language: null, attrs: ours ? attrs : {} };
  }
  const space = s.search(/\s/);
  const language = space < 0 ? s : s.slice(0, space);
  const rest = space < 0 ? "" : s.slice(space).trim();
  const inner = rest.startsWith("{") ? attrLineContent(rest) : undefined;
  return { language, attrs: inner === undefined ? {} : parseDirectiveAttributes(inner) };
}

const POSITIVE = /^[1-9]\d*$/;

/** `3,5-7` → [3,5,6,7], sorted and unique. */
export function parseLineSet(text: string): number[] | { error: string } {
  const error = { error: `'${text.trim()}' is not a list of line numbers and ranges (e.g. 3,5-7)` };
  const out = new Set<number>();
  const parts = text.split(",").map((p) => p.trim());
  for (const part of parts) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m || !POSITIVE.test(m[1] ?? "")) return error;
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (to < from) return error;
    for (let n = from; n <= to; n++) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/** `10-40`, `10-` (to the end) or `-20` (from line 1). */
export function parseLineRange(text: string): { from: number; to?: number } | { error: string } {
  const t = text.trim();
  const error = { error: `'${t}' is not a line range (e.g. 10-40, 10- or -20)` };
  const m = /^(\d*)-(\d*)$/.exec(t);
  if (!m || (m[1] === "" && m[2] === "")) return error;
  if ((m[1] !== "" && !POSITIVE.test(m[1] ?? "")) || (m[2] !== "" && !POSITIVE.test(m[2] ?? "")))
    return error;
  const from = m[1] === "" ? 1 : Number(m[1]);
  if (m[2] === "") return { from };
  const to = Number(m[2]);
  return to < from ? error : { from, to };
}

/**
 * Options for a fence (`kind: "fence"`) or a `::code` file (`kind: "file"`), with the
 * problems found. Printed lines run from `firstLine` for `lineCount` lines; `start`
 * (fences only) replaces `firstLine`. Numbers are on for marked lines and for file
 * excerpts (`hasLines`) unless `numbers` says otherwise.
 */
export function codeOptions(
  attrs: Record<string, string>,
  where: { kind: "fence" | "file"; lineCount: number; firstLine: number; hasLines: boolean },
): { options: CodeOptions; issues: CodeIssue[] } {
  const issues: CodeIssue[] = [];
  const error = (message: string) => issues.push({ severity: "error", message });
  const known: readonly string[] = where.kind === "fence" ? FENCE_ATTRS : FILE_ATTRS;
  for (const key of Object.keys(attrs)) {
    if (!known.includes(key)) error(`unknown attribute '${key}' (known: ${known.join(", ")})`);
  }

  let firstLine = where.firstLine;
  if (where.kind === "fence" && attrs.start !== undefined) {
    if (POSITIVE.test(attrs.start.trim())) firstLine = Number(attrs.start.trim());
    else error("start must be a whole number of 1 or more");
  }

  let highlight: number[] = [];
  if (attrs.highlight !== undefined) {
    const set = parseLineSet(attrs.highlight);
    if ("error" in set) error(`highlight: ${set.error}`);
    else {
      const last = firstLine + where.lineCount - 1;
      const outside = set.find((n) => n < firstLine || n > last);
      if (outside !== undefined) {
        error(`highlight: line ${outside} is outside the code (lines ${firstLine}-${last})`);
      } else highlight = set;
    }
  }

  let numbers = highlight.length > 0 || (where.kind === "file" && where.hasLines);
  if (attrs.numbers !== undefined) {
    if (attrs.numbers === "true" || attrs.numbers === "false") numbers = attrs.numbers === "true";
    else error("numbers must be true or false");
  }
  return { options: { highlight, numbers, firstLine }, issues };
}
