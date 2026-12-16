import { escapeTeX } from "../../sdk/tex.js";
import type { ChartData } from "../../sdk/types.js";
import { parseChartNumber } from "../numbers.js";
import type { ChartParams } from "../render.js";
import { attrNumber } from "../validate.js";

/** A data cell as a number, or undefined when empty (validation rejected the rest). */
export function cellValue(data: ChartData, row: number, col: number): number | undefined {
  const r = parseChartNumber(data.rows[row]?.[col] ?? "", data.dataFormat);
  return "value" in r ? r.value : undefined;
}

/** A number as pgfplots reads it in coordinates. */
export const num = (n: number): string => String(n);

/** Escaped unit with a thin space before it, or "" without a unit. */
export function unitSuffix(params: ChartParams): string {
  const unit = params.unit?.trim();
  return unit ? `\\,${escapeTeX(unit)}` : "";
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/** The axis width as a fraction of the line: `width`, narrowed for a legend on the right. */
function axisWidth(params: ChartParams): number {
  const width = params.width ? attrNumber(params.width) : undefined;
  // A legend on the right sits outside the axis: narrow the axis so both fit the line.
  return round3((width ?? 1) * (params.legend === "right" ? 0.78 : 1));
}

/** Axis options every axis-based chart shares: size, number format, title. */
export function commonAxisOptions(params: ChartParams, data: ChartData): string[] {
  const height = params.height ? attrNumber(params.height) : undefined;
  const opts = [
    `width=${axisWidth(params)}\\linewidth`,
    `height=${height ?? 0.35}\\textheight`,
    ...(data.numberFormat === "comma" ? ["/pgf/number format/use comma"] : []),
    "/pgf/number format/1000 sep={}",
  ];
  if (params.title) opts.push(`title={${escapeTeX(params.title)}}`);
  return opts;
}

/** Category labels under the x axis wrap within one category step instead of overlapping. */
export function categoryLabelStyle(params: ChartParams, categories: number): string {
  const step = round3((axisWidth(params) * 0.8) / Math.max(1, categories));
  return `xticklabel style={align=center,text width=${step}\\linewidth}`;
}

/**
 * Shrink the picture when it would be wider than the line: pgfplots sizes the axis, not
 * long tick labels next to it. A picture that fits keeps its size.
 */
export function fitToLine(picture: string[]): string[] {
  return ["\\begin{adjustbox}{max width=\\linewidth}", ...picture, "\\end{adjustbox}"];
}

/** Legend placement, or undefined when no legend is drawn. */
export function legendOptions(
  params: ChartParams,
  series: number,
  auto = series > 1,
  polar = false,
): string | undefined {
  const legend = params.legend ?? "auto";
  if (legend === "none" || (legend === "auto" && !auto)) return undefined;
  if (legend === "right") return "legend pos=outer north east";
  if (polar) return "legend style={at={(0.5,-0.1)},anchor=north,legend columns=-1}";
  // Below the tick labels, and below the x label when there is one.
  const shift = params.xlabel ? "-2.4em" : "-0.6em";
  return `legend style={at={(xticklabel cs:0.5)},anchor=north,yshift=${shift},legend columns=-1}`;
}

export const isTrue = (v: string | undefined): boolean => v !== undefined && v !== "false";
