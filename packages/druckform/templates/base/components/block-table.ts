import { type BlockElement, type RenderCtx, sanitizeLabelId } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = { name: "block:table", description: "Markdown table", acceptsChildren: false };
export const preamble = [
  "\\usepackage{tabularx}",
  "\\usepackage{booktabs}",
  "\\usepackage{array}",
  "\\usepackage{capt-of}",
  "\\usepackage{xltabular}",
  // Page-breaking tables (see render()). Spacing and caption width match the
  // non-breaking form; \LTleft keeps a table in a list aligned with its item.
  "\\makeatletter",
  // \druckTableCheck picks the form: non-breaking inside boxes (\ifinner:
  // minipage, pull quote, float) and on a list item's label line (\if@inlabel:
  // the label only appears once a paragraph starts, and longtable starts none).
  "\\newif\\ifdruckTableNoBreak",
  "\\newcommand{\\druckTableCheck}{%",
  "  \\druckTableNoBreakfalse%",
  "  \\ifinner\\druckTableNoBreaktrue\\fi%",
  "  \\if@inlabel\\druckTableNoBreaktrue\\fi%",
  "}",
  // Keep a table with the heading right above it. longtable's \LT@start ends
  // the page after the heading when the first head and one row do not fit,
  // ignoring \if@nobreak. So: the setup notes \if@nobreak (the table's own
  // processing resets it), and just before \LT@start (the token after
  // \LT@echunk; the head and foot calls are followed by something else) a
  // guard as tall as \LTpre + first head + foot + first row is put after the
  // heading, followed by a legal break. If the guard does not fit, the page
  // builder breaks at the best earlier point, before the heading, while the
  // normal output routine is still active. The guard's shrink cancels the
  // page's shrink, matching \LT@start's own fit test. Then it is taken back.
  "\\newif\\ifdruck@LTkeep",
  "\\newdimen\\druck@LTneed",
  "\\newdimen\\druck@LTshrink",
  "\\newcommand{\\druckLongTableSetup}{%",
  "  \\if@nobreak\\global\\druck@LTkeeptrue\\else\\global\\druck@LTkeepfalse\\fi%",
  "  \\setlength{\\LTpre}{\\medskipamount}%",
  "  \\setlength{\\LTpost}{\\medskipamount}%",
  "  \\setlength{\\LTcapwidth}{\\linewidth}%",
  "  \\setlength{\\LTleft}{\\@totalleftmargin}%",
  "  \\setlength{\\LTright}{\\fill}%",
  "}",
  "\\let\\druck@LTechunk\\LT@echunk",
  "\\def\\LT@echunk{\\druck@LTechunk\\futurelet\\druck@LTnext\\druck@LTkeepcheck}",
  "\\def\\druck@LTkeepcheck{%",
  "  \\ifx\\druck@LTnext\\LT@start",
  "    \\ifx\\LT@start\\endgraf\\else",
  "      \\ifdruck@LTkeep\\global\\druck@LTkeepfalse\\druck@LTkeep\\fi",
  "    \\fi",
  "  \\fi}",
  "\\def\\druck@LTkeep{%",
  "  \\global\\druck@LTneed\\LTpre",
  "  \\global\\advance\\druck@LTneed\\ht\\ifvoid\\LT@firsthead\\LT@head\\else\\LT@firsthead\\fi",
  "  \\global\\advance\\druck@LTneed\\dp\\ifvoid\\LT@firsthead\\LT@head\\else\\LT@firsthead\\fi",
  "  \\global\\advance\\druck@LTneed\\ht\\LT@foot",
  "  \\dimen@ii\\vfuzz\\vfuzz\\maxdimen",
  "  \\setbox\\tw@\\copy\\z@",
  "  \\setbox\\tw@\\vsplit\\tw@ to \\ht\\@arstrutbox",
  "  \\setbox\\tw@\\vbox{\\unvbox\\tw@}%",
  "  \\vfuzz\\dimen@ii",
  "  \\global\\advance\\druck@LTneed\\ht\\ifdim\\ht\\@arstrutbox>\\ht\\tw@\\@arstrutbox\\else\\tw@\\fi",
  "  \\global\\advance\\druck@LTneed\\dp\\ifdim\\dp\\@arstrutbox>\\dp\\tw@\\@arstrutbox\\else\\tw@\\fi",
  "  \\endgraf\\nobreak",
  "  \\global\\druck@LTshrink\\pageshrink",
  "  \\vskip\\druck@LTneed minus -\\druck@LTshrink",
  "  \\penalty9999",
  "  \\vskip-\\druck@LTneed minus \\druck@LTshrink}",
  "\\makeatother",
].join("\n");

// Inlined copy of `isNumericCell` from src/latex/table-attrs.ts (bundled
// components cannot import src/). A unit test keeps the two in agreement.
// Cells arrive as inline LaTeX, so `\%`, `\$`, `\&` are unescaped first.
export function isNumericCell(text: string): boolean {
  const t = text.replace(/\\([%$&])/g, "$1");
  return /^[+\-−]?\d(?:[\d.,']|[ \u2009\u202F\u00A0](?=\d))*(\s?[^\d\s]{1,4})?$/u.test(t.trim());
}

type Align = "left" | "center" | "right" | null;

function colType(align: Align, factor?: number): string {
  const hsize = factor === undefined ? "" : `\\hsize=${factor}\\hsize`;
  if (align === "center") return `>{${hsize}\\centering\\arraybackslash}X`;
  if (align === "right") return `>{${hsize}\\raggedleft\\arraybackslash}X`;
  return `>{${hsize}\\raggedright\\arraybackslash}X`;
}

function factor(widths: number[], i: number): number {
  const sum = widths.reduce((a, b) => a + b, 0);
  return Number(((widths.length * (widths[i] ?? 0)) / sum).toFixed(4));
}

type TableElement = Extract<BlockElement, { kind: "table" }>;
type Parts = { cols: string; header: string; body: string };

function tableParts(element: TableElement, ctx: RenderCtx): Parts {
  const attrs = element.attrs;
  const numericOn =
    attrs.classes.includes("numeric") || ctx.frontmatter?.["table-numeric-align"] === "true";
  const aligns: Align[] = element.alignments.map((a, i) => {
    if (!numericOn || a !== null) return a;
    const cells = element.rows.map((r) => r[i] ?? "").filter((c) => c.trim() !== "");
    return cells.length > 0 && cells.every(isNumericCell) ? "right" : a;
  });
  const widths = attrs.widths;
  const cols = aligns
    .map((a, i) =>
      colType(a, widths && widths.length === aligns.length ? factor(widths, i) : undefined),
    )
    .join("");
  const header = `${element.header.map((c) => `\\textbf{${c}}`).join(" & ")} \\\\`;
  const body = element.rows.map((r) => `${r.join(" & ")} \\\\`).join("\n");
  return { cols, header, body };
}

const COMPACT = "\\small\\renewcommand{\\arraystretch}{0.85}";

// Non-breaking form: usable inside boxes (minipage, pull quote, float).
function fallbackTable(element: TableElement, { cols, header, body }: Parts): string {
  const attrs = element.attrs;
  const tabular = [
    `\\begin{tabularx}{\\linewidth}{${cols}}`,
    "\\toprule",
    header,
    "\\midrule",
    body,
    "\\bottomrule",
    "\\end{tabularx}",
  ].join("\n");
  const compact = attrs.classes.includes("compact");
  const hasCaption = attrs.caption !== undefined;
  if (!compact && !hasCaption) return tabular;
  const lines: string[] = [];
  if (hasCaption) lines.push("\\par\\medskip\\noindent", "\\begin{minipage}{\\linewidth}");
  if (compact) lines.push(`${hasCaption ? "" : "\\noindent"}{${COMPACT}`);
  if (hasCaption) {
    const label = attrs.id !== undefined ? `\\label{tab:${sanitizeLabelId(attrs.id)}}` : "";
    lines.push(`\\captionof{table}{${attrs.caption}}${label}`);
    // capt-of leaves the caption nearly touching \toprule; add a little air.
    lines.push("\\vspace{4pt}");
  }
  lines.push(tabular);
  if (compact) lines.push("}");
  if (hasCaption) lines.push("\\end{minipage}\\par\\medskip");
  return lines.join("\n");
}

// Page-breaking form: caption and label only in the first head, header row
// repeated on every page, no rule where a page break falls.
function longTable(element: TableElement, { cols, header, body }: Parts): string {
  const attrs = element.attrs;
  const compact = attrs.classes.includes("compact") ? COMPACT : "";
  let caption = "";
  if (attrs.caption !== undefined) {
    const label = attrs.id !== undefined ? `\\label{tab:${sanitizeLabelId(attrs.id)}}` : "";
    caption = `\\caption{${attrs.caption}}${label}\\\\\n`;
  }
  return [
    `{${compact}\\druckLongTableSetup`,
    `\\begin{xltabular}{\\linewidth}{${cols}}`,
    `${caption}\\toprule`,
    header,
    "\\midrule",
    "\\endfirsthead",
    "\\toprule",
    header,
    "\\midrule",
    "\\endhead",
    "\\bottomrule",
    "\\endlastfoot",
    body,
    "\\end{xltabular}}",
  ].join("\n");
}

export function render(
  _params: unknown,
  _children: string,
  ctx: RenderCtx,
  element?: BlockElement,
): string {
  if (!element || element.kind !== "table") return "";
  const parts = tableParts(element, ctx);
  // \druckTableCheck (preamble) picks the non-breaking form where a
  // page-breaking table cannot work: inside boxes and on a list item's label line.
  return `\\par\\druckTableCheck\\ifdruckTableNoBreak\n${fallbackTable(element, parts)}\n\\else\n${longTable(element, parts)}\n\\fi`;
}
