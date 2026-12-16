import { escapeTeX, sanitizeLabelId } from "../sdk/tex.js";
import type { ChartData, RenderCtx } from "../sdk/types.js";
import { drawAxisChart } from "./draw/axis.js";
import { drawPie } from "./draw/pie.js";
import { drawRadar } from "./draw/radar.js";
import { drawRiskMatrix } from "./draw/risk-matrix.js";
import { drawWaterfall } from "./draw/waterfall.js";

/** A chart's attributes after defaults: every value is the string written. */
export type ChartParams = Record<string, string | undefined>;

/** The plot itself (no float, caption or data table). Filled in per chart type. */
function plot(params: ChartParams, data: ChartData, ctx: RenderCtx): string {
  switch (params.type) {
    case "bar":
    case "line":
    case "scatter":
      return drawAxisChart(params, data, ctx);
    case "pie":
      return drawPie(params, data, ctx);
    case "waterfall":
      return drawWaterfall(params, data, ctx);
    case "radar":
      return drawRadar(params, data, ctx);
    default:
      return drawRiskMatrix(params, data, ctx);
  }
}

/**
 * LaTeX for a chart: the plot, plus the data table when `show-data` is set, inside a
 * numbered figure when there is a caption, else centred where it is written.
 */
export function renderChart(params: ChartParams, data: ChartData, ctx: RenderCtx): string {
  const parts = [plot(params, data, ctx)];
  if (params["show-data"] === "true") parts.push(data.tableLatex);
  const inner = parts.join("\n\n");
  if (params.caption) {
    const label = params.id ? `\n\\label{fig:${sanitizeLabelId(params.id)}}` : "";
    return [
      "\\begin{figure}[htbp]",
      "\\centering",
      inner,
      `\\caption{${escapeTeX(params.caption)}}${label}`,
      "\\end{figure}",
    ].join("\n");
  }
  return ["\\begin{center}", inner, "\\end{center}"].join("\n");
}
