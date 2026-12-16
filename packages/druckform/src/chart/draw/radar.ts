import type { ChartData, RenderCtx } from "../../sdk/types.js";
import type { ChartParams } from "../render.js";
import { attrNumber } from "../validate.js";
import { cellValue, commonAxisOptions, legendOptions, num, unitSuffix } from "./common.js";
import { seriesColors } from "./palette.js";

/** Radar chart: a pgfplots polar axis, one spoke per row, one closed polygon per series. */
export function drawRadar(params: ChartParams, data: ChartData, ctx: RenderCtx): string {
  const { x, y } = data.cols;
  const n = data.rows.length;
  const step = 360 / n;
  const angle = (i: number) => num(Math.round(i * step * 1000) / 1000);
  const largest = Math.max(
    0,
    ...y.flatMap((col) => data.rows.map((_, r) => cellValue(data, r, col) ?? 0)),
  );
  const max = params.max ? (attrNumber(params.max) ?? Math.ceil(largest)) : Math.ceil(largest);
  const height = params.height ? (attrNumber(params.height) ?? 0.35) : 0.35;
  const unit = unitSuffix(params);

  // A polar axis is round: its width follows the height.
  const opts = commonAxisOptions(params, data).filter((o) => !o.startsWith("width="));
  opts.push(
    `width=${height}\\textheight`,
    `xtick={${Array.from({ length: n }, (_, i) => angle(i)).join(",")}}`,
    `xticklabels={${data.rows.map((_, r) => `{${data.cellLatex[r]?.[x] ?? ""}}`).join(",")}}`,
    "ymin=0",
    `ymax=${num(max)}`,
  );
  if (unit) opts.push(`yticklabel={\\pgfmathprintnumber{\\tick}${unit}}`);
  const legend = legendOptions(params, y.length, y.length > 1, true);
  if (legend) opts.push(legend);

  const colors = seriesColors(ctx, y.length, params.colors);
  const plots = y.map((col, s) => {
    const pts = data.rows.map((_, r) => `(${angle(r)},${num(cellValue(data, r, col) ?? 0)})`);
    pts.push(`(360,${num(cellValue(data, 0, col) ?? 0)})`);
    const c = colors[s] ?? "black";
    const entry = legend ? `\n\\addlegendentry{${data.headerLatex[col] ?? ""}}` : "";
    return `\\addplot+[color=${c},mark options={fill=${c}},fill=${c},fill opacity=0.15] coordinates {${pts.join(" ")}};${entry}`;
  });
  return [
    "\\begin{tikzpicture}",
    `\\begin{polaraxis}[${opts.join(",\n  ")}]`,
    ...plots,
    "\\end{polaraxis}",
    "\\end{tikzpicture}",
  ].join("\n");
}
