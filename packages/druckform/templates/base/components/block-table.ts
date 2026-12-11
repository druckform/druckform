import { type BlockElement, type RenderCtx, sanitizeLabelId } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = { name: "block:table", description: "Markdown table", acceptsChildren: false };
export const preamble = [
  "\\usepackage{tabularx}",
  "\\usepackage{booktabs}",
  "\\usepackage{array}",
  "\\usepackage{capt-of}",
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

export function render(
  _params: unknown,
  _children: string,
  ctx: RenderCtx,
  element?: BlockElement,
): string {
  if (!element || element.kind !== "table") return "";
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
  if (compact)
    lines.push(`${hasCaption ? "" : "\\noindent"}{\\small\\renewcommand{\\arraystretch}{0.85}`);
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
