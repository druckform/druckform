import type { BlockElement, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "block:codeblock",
  description: "Fenced code block",
  acceptsChildren: false,
};

/** Fallback colours: \providecolor keeps a style's codeKeyword (druckCodeKeyword) etc. */
const COLOURS: Record<string, string> = {
  Keyword: "8B1A8B",
  String: "0A7A2F",
  Comment: "6A737D",
  Number: "0550AE",
  Function: "6F42C1",
  Type: "B35900",
  Meta: "1A5FB4",
  Variable: "953800",
  Added: "116329",
  Removed: "B3261E",
};

export const preamble = [
  "\\usepackage{fvextra}",
  ...Object.entries(COLOURS).map(([g, hex]) => `\\providecolor{druckCode${g}}{HTML}{${hex}}`),
  // Marked-line band: the style's codeHighlight, else a light accent, else light yellow.
  "\\makeatletter",
  "\\@ifundefinedcolor{druckCodeHighlight}{\\@ifundefinedcolor{druckAccent}{\\definecolor{druckCodeHighlight}{HTML}{FFF3B0}}{\\colorlet{druckCodeHighlight}{druckAccent!12!white}}}{}",
  // Line numbers: bold for marked lines (\\druckCodeMarked lists them as ,2,3,).
  "\\newcommand{\\druckCodeMarked}{}",
  "\\newcommand{\\druckCodeLineNo}[1]{\\edef\\druck@tmp{\\noexpand\\in@{,#1,}{\\druckCodeMarked}}\\druck@tmp\\ifin@\\textbf{#1}\\else#1\\fi}",
  "\\renewcommand{\\theFancyVerbLine}{\\rmfamily\\tiny\\druckCodeLineNo{\\arabic{FancyVerbLine}}}",
  "\\makeatother",
  // One token: \druckCode{Group}{text}; comments are italic.
  "\\newcommand{\\druckCode}[2]{\\csname druckCodeStyle#1\\endcsname{#2}}",
  ...Object.keys(COLOURS).map((g) =>
    g === "Comment"
      ? `\\newcommand{\\druckCodeStyle${g}}[1]{\\textcolor{druckCode${g}}{\\itshape #1}}`
      : `\\newcommand{\\druckCodeStyle${g}}[1]{\\textcolor{druckCode${g}}{#1}}`,
  ),
  "\\newcommand{\\druckCodeBS}{\\char92\\relax}",
  "\\newcommand{\\druckCodeLB}{\\char123\\relax}",
  "\\newcommand{\\druckCodeRB}{\\char125\\relax}",
  // Inline code; a template may restyle it.
  "\\providecommand{\\druckInlineCode}[1]{\\texttt{#1}}",
].join("\n");

/** Elements built by third-party code may lack `highlighted`: escape the raw code. */
const escapeVerbatim = (s: string): string =>
  s.replace(/[\\{}]/g, (c) =>
    c === "\\" ? "\\druckCodeBS{}" : c === "{" ? "\\druckCodeLB{}" : "\\druckCodeRB{}",
  );

export function render(
  _params: unknown,
  _children: string,
  _ctx: RenderCtx,
  element?: BlockElement,
): string {
  if (!element || element.kind !== "codeblock") return "";
  const attrs = element.attrs ?? { highlight: [], numbers: false, firstLine: 1 };
  const opts = [
    "commandchars=\\\\\\{\\}",
    "breaklines",
    "breakanywhere",
    "obeytabs",
    "tabsize=4",
    "frame=single",
    "fontsize=\\small",
  ];
  if (attrs.numbers) opts.push("numbers=left");
  if (attrs.firstLine !== 1) opts.push(`firstnumber=${attrs.firstLine}`);
  if (attrs.highlight.length > 0) {
    opts.push(`highlightlines={${attrs.highlight.join(",")}}`, "highlightcolor=druckCodeHighlight");
  }
  const body = element.highlighted ?? escapeVerbatim(element.code);
  const verbatim = `\\begin{Verbatim}[${opts.join(",")}]\n${body}\n\\end{Verbatim}`;
  if (attrs.highlight.length === 0) return verbatim;
  // A group sets the marked lines for this block's line numbers only.
  return `\\begingroup\\def\\druckCodeMarked{,${attrs.highlight.join(",")},}\n${verbatim}\n\\endgroup`;
}
