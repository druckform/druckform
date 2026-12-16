import type { ChartColumns } from "../sdk/types.js";
import { type NumberFormat, parseChartNumber } from "./numbers.js";
import type { ChartSource } from "./source.js";
import { type ChartWords, chartWords } from "./words.js";

export const CHART_TYPES = [
  "bar",
  "line",
  "pie",
  "scatter",
  "radar",
  "risk-matrix",
  "waterfall",
] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export type { ChartColumns };

export interface ChartIssue {
  severity: "error" | "warning";
  message: string;
  line: number;
  /** Absolute CSV path when the problem is in a `src` file's row. */
  file?: string;
}

export interface ChartValidationOptions {
  numberFormat: NumberFormat;
  lang?: string;
}

const LEGENDS = ["auto", "none", "right", "below"];
const SHOW_DATA_MAX_ROWS = 25;
/** Types whose value cells may be empty (a gap, no bar, no point). */
const GAPS_ALLOWED = new Set<string>(["bar", "line", "scatter"]);

const norm = (s: string) => s.trim().toLowerCase();

const NUMBER_FORMATS: readonly string[] = ["comma", "point"];
/** Types that draw one series per value column and need at least one. */
const NEEDS_VALUE_COLUMN = new Set<string>(["bar", "line", "scatter", "radar", "waterfall"]);

/** How a chart's data cells are written: its `numberformat` attribute, else the document's. */
export function chartDataFormat(
  params: Record<string, string | undefined>,
  documentFormat: NumberFormat,
): NumberFormat {
  const v = params.numberformat;
  return v === "comma" || v === "point" ? v : documentFormat;
}

/** Attribute number: either decimal separator, since attributes are not data. */
export function attrNumber(text: string): number | undefined {
  for (const fmt of ["point", "comma"] as const) {
    const r = parseChartNumber(text, fmt);
    if ("value" in r) return r.value;
  }
  return undefined;
}

/** Whether a waterfall cell is the running-total keyword. */
export function isTotalCell(text: string, words: ChartWords): boolean {
  return words.total.includes(norm(text));
}

/** Resolve the columns a chart reads, or an error naming the missing column. */
export function resolveChartColumns(
  params: Record<string, string>,
  src: ChartSource,
  words: ChartWords,
): ChartColumns | { error: string } {
  const names = src.columns.map(norm);
  const find = (name: string): number | { error: string } => {
    const i = names.indexOf(norm(name));
    return i >= 0
      ? i
      : { error: `no column '${name.trim()}' (columns: ${src.columns.join(", ")})` };
  };
  const findAny = (candidates: string[]): number | undefined => {
    const i = names.findIndex((n) => candidates.includes(n));
    return i >= 0 ? i : undefined;
  };

  if (params.type === "risk-matrix") {
    const likelihood = params.likelihood ? find(params.likelihood) : findAny(words.likelihood);
    const impact = params.impact ? find(params.impact) : findAny(words.impact);
    if (typeof likelihood === "object") return likelihood;
    if (typeof impact === "object") return impact;
    if (likelihood === undefined || impact === undefined) {
      return {
        error: `a risk matrix needs a likelihood column (${words.likelihoodTitle}) and an impact column (${words.impactTitle}), or name them with likelihood= and impact=`,
      };
    }
    const id = params["id-column"] ? find(params["id-column"]) : findAny(words.id);
    if (typeof id === "object") return id;
    let x: number | { error: string };
    if (params.x) x = find(params.x);
    else {
      x = src.columns.findIndex((_, i) => i !== likelihood && i !== impact && i !== id);
      if (x < 0) return { error: "a risk matrix needs a column with the risk names" };
    }
    if (typeof x === "object") return x;
    return { x, y: [], ...(id !== undefined && { id }), likelihood, impact };
  }

  let label: number | undefined;
  if (params.type === "scatter" && params.label) {
    const l = find(params.label);
    if (typeof l === "object") return l;
    label = l;
  }
  // The default x is the first column that is not the label column.
  const x = params.x ? find(params.x) : label === 0 ? 1 : 0;
  if (typeof x === "object") return x;
  let y: number[];
  if (params.y) {
    y = [];
    for (const name of params.y.split(",")) {
      const i = find(name);
      if (typeof i === "object") return i;
      y.push(i);
    }
  } else {
    y = src.columns.map((_, i) => i).filter((i) => i !== x && i !== label);
  }
  return { x, y, ...(label !== undefined && { label }) };
}

/**
 * Check a chart's attributes and data. `params` are defaults-merged. Lines point at the
 * offending row (or the directive); `file` is set for rows of a `src` CSV file.
 */
export function validateChart(
  params: Record<string, string>,
  src: ChartSource,
  opts: ChartValidationOptions,
): ChartIssue[] {
  const issues: ChartIssue[] = [];
  const at = (message: string, row?: number, severity: ChartIssue["severity"] = "error") => {
    const line = row === undefined ? src.line : (src.rowLines[row] ?? src.line);
    issues.push({
      severity,
      message,
      line,
      ...(row !== undefined && src.file !== undefined && { file: src.file }),
    });
  };
  const type = params.type ?? "";
  if (!(CHART_TYPES as readonly string[]).includes(type)) {
    at(`type must be one of ${CHART_TYPES.join(", ")}`);
    return issues;
  }

  if (params.legend !== undefined && !LEGENDS.includes(params.legend)) {
    at(`legend must be one of ${LEGENDS.join(", ")}`);
  }
  for (const key of ["height", "width"]) {
    const v = params[key];
    if (v === undefined) continue;
    const n = attrNumber(v);
    if (n === undefined || n <= 0 || n > 1) {
      at(`${key} must be a number above 0 and at most 1 (got '${v}')`);
    }
  }
  for (const key of ["ymin", "ymax", "max"]) {
    const v = params[key];
    if (v !== undefined && attrNumber(v) === undefined) at(`${key} must be a number (got '${v}')`);
  }
  if (params.numberformat !== undefined && !NUMBER_FORMATS.includes(params.numberformat)) {
    at("numberformat must be 'comma' or 'point'");
  }
  if (params.id !== undefined && params.caption === undefined) {
    at(
      `id needs a caption: only a captioned chart is numbered, so :ref[${params.id}] has nothing to point to`,
    );
  }
  if (src.rows.length === 0) {
    at("chart has no data rows");
    return issues;
  }
  const dataFormat = chartDataFormat(params, opts.numberFormat);

  const words = chartWords(opts.lang);
  const cols = resolveChartColumns(params, src, words);
  if ("error" in cols) {
    at(cols.error);
    return issues;
  }

  const cellNumber = (row: number, col: number, emptyOk: boolean): number | undefined => {
    const text = src.rows[row]?.[col] ?? "";
    const column = src.columns[col] ?? "";
    const r = parseChartNumber(text, dataFormat);
    if ("error" in r) {
      at(`${column}: ${r.error}`, row);
      return undefined;
    }
    if ("empty" in r) {
      if (!emptyOk) at(`${column}: empty cell (a ${type} chart needs a value in every row)`, row);
      return undefined;
    }
    return r.value;
  };

  if (type === "risk-matrix") {
    const levelsText = params.levels ?? "5";
    const levels = attrNumber(levelsText);
    if (levels === undefined || !Number.isInteger(levels) || levels < 2 || levels > 10) {
      at(`levels must be a whole number from 2 to 10 (got '${levelsText}')`);
      return issues;
    }
    if (params["x-axis"] !== undefined && !["impact", "likelihood"].includes(params["x-axis"])) {
      at("x-axis must be 'impact' or 'likelihood'");
    }
    for (const key of ["likelihood-labels", "impact-labels"]) {
      const v = params[key];
      if (v === undefined) continue;
      const n = v.split(",").length;
      if (n !== levels) at(`${key} has ${n} entries; levels is ${levels}`);
    }
    for (let r = 0; r < src.rows.length; r++) {
      for (const c of [cols.likelihood, cols.impact]) {
        if (c === undefined) continue;
        const text = (src.rows[r]?.[c] ?? "").trim();
        const v = parseChartNumber(text, dataFormat);
        if (!("value" in v) || !Number.isInteger(v.value) || v.value < 1 || v.value > levels) {
          at(`${src.columns[c]}: ${text} is not a whole number from 1 to ${levels}`, r);
        }
      }
    }
    return issues;
  }

  if (NEEDS_VALUE_COLUMN.has(type) && cols.y.length === 0) {
    at(`a ${type} chart needs at least one value column`);
    return issues;
  }
  if (type === "pie" && cols.y.length !== 1) {
    const names = cols.y.map((i) => src.columns[i]).join(", ");
    at(
      `a pie chart needs exactly one value column (has ${cols.y.length}: ${names}); choose one with y=`,
    );
    return issues;
  }
  if (type === "radar" && src.rows.length < 3) {
    at(`a radar chart needs at least 3 rows (has ${src.rows.length})`);
  }

  const emptyOk = GAPS_ALLOWED.has(type);
  const sums = new Map<number, number>();
  const counts = new Map<number, number>();
  let bad = false;
  for (let r = 0; r < src.rows.length; r++) {
    if (type === "scatter") cellNumber(r, cols.x, false);
    for (const c of cols.y) {
      const text = src.rows[r]?.[c] ?? "";
      if (type === "waterfall" && isTotalCell(text, words)) {
        if (r === 0) at("a waterfall cannot start with a total row", r);
        continue;
      }
      const before = issues.length;
      const v = cellNumber(r, c, emptyOk);
      if (issues.length > before) bad = true;
      if (v === undefined) continue;
      sums.set(c, (sums.get(c) ?? 0) + v);
      counts.set(c, (counts.get(c) ?? 0) + 1);
      if ((type === "pie" || type === "radar") && v < 0) {
        bad = true;
        at(`${src.columns[c]}: a ${type} chart cannot show negative values ('${text.trim()}')`, r);
      }
    }
  }
  // Whole-series checks only on data whose cells are all valid, to report one cause.
  if (!bad) {
    for (const c of cols.y) {
      const name = src.columns[c] ?? "";
      if (!counts.get(c)) at(`${name}: the series has no values`);
      else if (type === "pie" && sums.get(c) === 0) at(`${name}: the pie values add up to 0`);
    }
  }

  if (params["show-data"] === "true" && src.rows.length > SHOW_DATA_MAX_ROWS) {
    at(
      `show-data table has ${src.rows.length} rows; inside a figure it cannot break across pages`,
      undefined,
      "warning",
    );
  }
  return issues;
}
