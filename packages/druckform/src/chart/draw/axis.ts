import { escapeTeX } from "../../sdk/tex.js";
import type { ChartData, RenderCtx } from "../../sdk/types.js";
import type { ChartParams } from "../render.js";
import { attrNumber } from "../validate.js";
import {
  categoryLabelStyle,
  cellValue,
  commonAxisOptions,
  fitToLine,
  isTrue,
  legendOptions,
  num,
  unitSuffix,
} from "./common.js";
import { seriesColors } from "./palette.js";

/** Bar, line and scatter charts as one pgfplots axis. */
export function drawAxisChart(params: ChartParams, data: ChartData, ctx: RenderCtx): string {
  const type = params.type;
  const { x, y } = data.cols;
  const horizontal = type === "bar" && isTrue(params.horizontal);
  const stacked = type === "bar" && isTrue(params.stacked);
  const n = data.rows.length;
  // Line charts use real x values when every x cell is a number; scatter always does.
  const numericX =
    type === "scatter" ||
    (type === "line" && data.rows.every((_, r) => cellValue(data, r, x) !== undefined));
  const catAxis = horizontal ? "y" : "x";
  const valAxis = horizontal ? "x" : "y";
  const unit = unitSuffix(params);

  const opts = commonAxisOptions(params, data);
  if (type === "bar") {
    opts.push(`${horizontal ? "xbar" : "ybar"}${stacked ? " stacked" : ""}`);
    // Positions are 1..n: a group takes 0.7 of the step, split between its bars.
    opts.push(
      `bar width=${stacked ? 0.6 : Math.round((0.7 / Math.max(1, y.length)) * 1000) / 1000}`,
    );
  }
  if (!numericX) {
    const ticks = Array.from({ length: n }, (_, i) => i + 1).join(",");
    const labels = data.rows.map((_, r) => `{${data.cellLatex[r]?.[x] ?? ""}}`).join(",");
    opts.push(`${catAxis}tick={${ticks}}`, `${catAxis}ticklabels={${labels}}`);
    opts.push(`enlarge ${catAxis} limits=${type === "bar" ? "{abs=0.6}" : 0.05}`);
    if (horizontal) opts.push("y dir=reverse");
    else opts.push(categoryLabelStyle(params, n));
  }
  if (type === "line") opts.push("unbounded coords=jump");
  // Whole-number x values (years, counts) get their ticks on the data, not in between.
  if (
    type === "line" &&
    numericX &&
    data.rows.every((_, r) => Number.isInteger(cellValue(data, r, x) ?? 0))
  ) {
    opts.push("xtick=data");
  }
  if (type === "scatter") opts.push("only marks");
  if (type === "line" && params.markers === "false") opts.push("no markers");
  if (params.xlabel) opts.push(`xlabel={${escapeTeX(params.xlabel)}}`);
  if (params.ylabel) opts.push(`ylabel={${escapeTeX(params.ylabel)}}`);
  for (const key of ["ymin", "ymax"] as const) {
    const v = params[key] ? attrNumber(params[key]) : undefined;
    if (v !== undefined) opts.push(`${valAxis}${key.slice(1)}=${num(v)}`);
  }
  // Bars grow from 0: without negative values the value axis starts there.
  if (type === "bar" && !params.ymin) {
    const negative = y.some((col) => data.rows.some((_, r) => (cellValue(data, r, col) ?? 0) < 0));
    if (!negative) opts.push(`${valAxis}min=0`);
  }
  if (unit) opts.push(`${valAxis}ticklabel={\\pgfmathprintnumber{\\tick}${unit}}`);
  const label = data.cols.label;
  if (type === "scatter" && label !== undefined) {
    opts.push("point meta=explicit symbolic", "nodes near coords={\\pgfplotspointmeta}");
  } else if (isTrue(params.values)) {
    opts.push(`nodes near coords={\\pgfmathprintnumber{\\pgfplotspointmeta}${unit}}`);
  }
  if (isTrue(params.values) || (type === "scatter" && label !== undefined)) {
    opts.push("every node near coord/.append style={font=\\footnotesize,text=black}");
  }
  const legend = legendOptions(params, y.length);
  if (legend) opts.push(legend);

  const colors = seriesColors(ctx, y.length, params.colors);
  const plots = y.map((col, s) => {
    const points: string[] = [];
    for (let r = 0; r < n; r++) {
      const v = cellValue(data, r, col);
      const pos = numericX ? num(cellValue(data, r, x) ?? 0) : String(r + 1);
      if (v === undefined) {
        if (type === "line") points.push(`(${pos},nan)`);
        // pgfplots stacks only series with equal point counts; an empty cell adds nothing.
        else if (stacked) points.push(horizontal ? `(0,${pos})` : `(${pos},0)`);
        continue;
      }
      const meta =
        type === "scatter" && label !== undefined ? ` [{${data.cellLatex[r]?.[label] ?? ""}}]` : "";
      points.push(horizontal ? `(${num(v)},${pos})${meta}` : `(${pos},${num(v)})${meta}`);
    }
    const color = colors[s] ?? "black";
    const style =
      type === "bar"
        ? `fill=${color},draw=${color}`
        : `color=${color},mark options={fill=${color}}`;
    const entry = legend ? `\n\\addlegendentry{${data.headerLatex[col] ?? ""}}` : "";
    return `\\addplot+[${style}] coordinates {${points.join(" ")}};${entry}`;
  });

  return fitToLine([
    "\\begin{tikzpicture}",
    `\\begin{axis}[${opts.join(",\n  ")}]`,
    ...plots,
    "\\end{axis}",
    "\\end{tikzpicture}",
  ]).join("\n");
}
