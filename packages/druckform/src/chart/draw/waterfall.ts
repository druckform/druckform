import { escapeTeX } from "../../sdk/tex.js";
import type { ChartData, RenderCtx } from "../../sdk/types.js";
import type { ChartParams } from "../render.js";
import { attrNumber, isTotalCell } from "../validate.js";
import { chartWords } from "../words.js";
import {
  categoryLabelStyle,
  cellValue,
  commonAxisOptions,
  fitToLine,
  num,
  unitSuffix,
} from "./common.js";
import { tokenColor } from "./palette.js";

/**
 * Waterfall as a stacked bar chart: an invisible base series lifts each delta bar to the
 * running total; up, down and total bars are separate series so each has its colour.
 */
export function drawWaterfall(params: ChartParams, data: ChartData, ctx: RenderCtx): string {
  const { x } = data.cols;
  const col = data.cols.y[0] ?? 1;
  const words = chartWords(data.lang);
  const n = data.rows.length;
  const base: number[] = [];
  const up: number[] = [];
  const down: number[] = [];
  const totals: number[] = [];
  let running = 0;
  for (let r = 0; r < n; r++) {
    const text = data.rows[r]?.[col] ?? "";
    const isTotal = r > 0 && isTotalCell(text, words);
    const v = isTotal ? 0 : (cellValue(data, r, col) ?? 0);
    if (r === 0 || isTotal) {
      if (r === 0) running = v;
      base.push(0);
      up.push(0);
      down.push(0);
      totals.push(running);
    } else if (v >= 0) {
      base.push(running);
      up.push(v);
      down.push(0);
      totals.push(0);
      running += v;
    } else {
      running += v;
      base.push(running);
      up.push(0);
      down.push(-v);
      totals.push(0);
    }
  }

  const coords = (vals: number[]) => vals.map((v, i) => `(${i + 1},${num(v)})`).join(" ");
  const unit = unitSuffix(params);
  const opts = commonAxisOptions(params, data);
  opts.push(
    "ybar stacked",
    // pgfplots stacks negative values apart from positive ones by default; the invisible
    // base must lift every bar, also below zero.
    "stack negative=on previous",
    "bar width=0.6",
    `xtick={${Array.from({ length: n }, (_, i) => i + 1).join(",")}}`,
    `xticklabels={${data.rows.map((_, r) => `{${data.cellLatex[r]?.[x] ?? ""}}`).join(",")}}`,
    "enlarge x limits={abs=0.6}",
    categoryLabelStyle(params, n),
  );
  if (params.xlabel) opts.push(`xlabel={${escapeTeX(params.xlabel)}}`);
  if (params.ylabel) opts.push(`ylabel={${escapeTeX(params.ylabel)}}`);
  const ymin = params.ymin ? attrNumber(params.ymin) : undefined;
  const ymax = params.ymax ? attrNumber(params.ymax) : undefined;
  if (ymin !== undefined) opts.push(`ymin=${num(ymin)}`);
  else if (Math.min(...base, running) >= 0) opts.push("ymin=0");
  if (ymax !== undefined) opts.push(`ymax=${num(ymax)}`);
  if (unit) opts.push(`yticklabel={\\pgfmathprintnumber{\\tick}${unit}}`);

  const upColor = tokenColor(ctx, "chartUp") ?? "druckChartFallback3";
  const downColor = tokenColor(ctx, "chartDown") ?? "druckChartFallback6";
  const totalColor = tokenColor(ctx, "chartTotal") ?? "black!45";
  const series = (color: string, vals: number[]) =>
    `\\addplot+[fill=${color},draw=${color},forget plot] coordinates {${coords(vals)}};`;
  return fitToLine([
    "\\begin{tikzpicture}",
    `\\begin{axis}[${opts.join(",\n  ")}]`,
    `\\addplot+[draw=none,fill=none,forget plot] coordinates {${coords(base)}};`,
    series(upColor, up),
    series(downColor, down),
    series(totalColor, totals),
    "\\end{axis}",
    "\\end{tikzpicture}",
  ]).join("\n");
}
