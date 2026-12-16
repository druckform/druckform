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

/** Axis options every axis-based chart shares: size, number format, title. */
export function commonAxisOptions(params: ChartParams, data: ChartData): string[] {
  const width = params.width ? attrNumber(params.width) : undefined;
  const height = params.height ? attrNumber(params.height) : undefined;
  // A legend on the right sits outside the axis: narrow the axis so both fit the line.
  const fit = params.legend === "right" ? 0.78 : 1;
  const opts = [
    `width=${Math.round((width ?? 1) * fit * 1000) / 1000}\\linewidth`,
    `height=${height ?? 0.35}\\textheight`,
    ...(data.numberFormat === "comma" ? ["/pgf/number format/use comma"] : []),
    "/pgf/number format/1000 sep={}",
  ];
  if (params.title) opts.push(`title={${escapeTeX(params.title)}}`);
  return opts;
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
