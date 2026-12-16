import type { BlockElement, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "block:codeblock",
  description: "Fenced code block",
  acceptsChildren: false,
};

// Colours, \druckCode, \druckCodeStyle<Group>, \druckCodeBS/LB/RB and \druckInlineCode
// come from the engine (always emitted). This adds what is Verbatim-specific.
export const preamble = [
  "\\usepackage{fvextra}",
  // Inside a Verbatim, long tokens may break (as minted does).
  "\\newcommand{\\druckCodeBreakWrap}[1]{\\FancyVerbBreakStart#1\\FancyVerbBreakStop}",
  "\\makeatletter",
  // Line numbers: bold for marked lines (\\druckCodeMarked lists them as ,2,3,).
  "\\newcommand{\\druckCodeMarked}{}",
  "\\newcommand{\\druckCodeLineNo}[1]{\\edef\\druck@tmp{\\noexpand\\in@{,#1,}{\\druckCodeMarked}}\\druck@tmp\\ifin@\\textbf{#1}\\else#1\\fi}",
  "\\renewcommand{\\theFancyVerbLine}{\\rmfamily\\tiny\\druckCodeLineNo{\\arabic{FancyVerbLine}}}",
  "\\makeatother",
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
    "formatcom=\\let\\druckCodeWrap\\druckCodeBreakWrap",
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
