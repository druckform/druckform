import { resolveChartColumns } from "../../src/chart/validate.js";
import { chartWords } from "../../src/chart/words.js";
import type { ChartData, NumberFormat, RenderCtx } from "../../src/sdk/types.js";

/** A ctx whose colour tokens are `tokens`; ctx.color throws for others, like the real one. */
export function fakeCtx(tokens: string[] = []): RenderCtx {
  return {
    color: (name: string) => {
      if (!tokens.includes(name)) throw new Error(`unknown colour token '${name}'`);
      return `druck${name[0]?.toUpperCase()}${name.slice(1)}`;
    },
  } as unknown as RenderCtx;
}

/** Chart data from plain cells (typeset = raw text). */
export function data(
  params: Record<string, string>,
  columns: string[],
  rows: string[][],
  numberFormat: NumberFormat = "point",
  lang?: string,
  dataFormat: NumberFormat = numberFormat,
): ChartData {
  const src = { origin: "table" as const, columns, rows, rowLines: rows.map(() => 1), line: 1 };
  const cols = resolveChartColumns(params, src, chartWords(lang));
  if ("error" in cols) throw new Error(cols.error);
  return {
    kind: "chart-data",
    columns,
    rows,
    headerLatex: columns,
    cellLatex: rows,
    numberFormat,
    dataFormat,
    ...(lang !== undefined && { lang }),
    tableLatex: "TABLE",
    cols,
  };
}
