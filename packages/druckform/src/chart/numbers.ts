import type { NumberFormat } from "../sdk/types.js";

export type { NumberFormat };

export type ChartNumber = { value: number } | { empty: true } | { error: string };

/**
 * Read one chart data cell. Accepts an optional sign (`+`, `-`, Unicode minus), digits,
 * at most one decimal separator (the one `fmt` names) and an optional trailing `%`.
 * Thousands separators and the other separator are errors, never guessed at.
 */
export function parseChartNumber(text: string, fmt: NumberFormat): ChartNumber {
  const t = text.trim();
  if (t === "") return { empty: true };
  const dec = fmt === "comma" ? "," : ".";
  const other = fmt === "comma" ? "." : ",";
  const m = /^([+\-−]?)(\d+)(?:([.,])(\d+))?%?$/.exec(t);
  if (m && (m[3] === undefined || m[3] === dec)) {
    const sign = m[1] === "" || m[1] === "+" ? 1 : -1;
    const value = sign * Number(`${m[2]}${m[4] !== undefined ? `.${m[4]}` : ""}`);
    // pgfplots cannot draw Infinity; lint must catch what would break the compile.
    if (!Number.isFinite(value)) return { error: `'${t}' is too large` };
    return { value };
  }
  let hint = "";
  if (t.includes(other)) {
    const example = fmt === "comma" ? "write 1000 or 1,0" : "write 1000 or 1.0";
    hint = `; use '${dec}' as decimal separator (numberformat: ${fmt}) and no thousands separator: ${example}`;
  }
  return { error: `'${t}' is not a number${hint}` };
}
