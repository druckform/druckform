import { escapeTeX } from "../../sdk/tex.js";
import type { ChartData } from "../../sdk/types.js";
import { parseChartNumber } from "../numbers.js";
import type { ChartParams } from "../render.js";
import { attrNumber } from "../validate.js";

/** A data cell as a number, or undefined when empty (validation rejected the rest). */
export function cellValue(data: ChartData, row: number, col: number): number | undefined {
  const r = parseChartNumber(data.rows[row]?.[col] ?? "", data.numberFormat);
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
  const opts = [
    `width=${width ?? 1}\\linewidth`,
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
): string | undefined {
  const legend = params.legend ?? "auto";
  if (legend === "none" || (legend === "auto" && !auto)) return undefined;
  if (legend === "right") return "legend pos=outer north east";
  return "legend style={at={(0.5,-0.15)},anchor=north,legend columns=-1}";
}

export const isTrue = (v: string | undefined): boolean => v !== undefined && v !== "false";
