import fs from "node:fs";
import path from "node:path";
import { markdown } from "../latex/md-to-latex.js";
import type { ComponentBlock } from "../sdk/types.js";
import { parseCsv } from "./csv.js";

/** A chart's data as written: raw cell strings, before any number parsing. */
export interface ChartSource {
  origin: "table" | "csv";
  columns: string[];
  rows: string[][];
  /** 1-based source line of each row (in the document, or in the CSV file for `src`). */
  rowLines: number[];
  /** The CSV file for `src`; absent when the data is in the document. */
  file?: string;
  /** Line of the chart directive. */
  line: number;
}

export interface ChartSourceError {
  error: string;
  line: number;
  file?: string;
}

const BODY_ERROR = "chart body must be exactly one Markdown table or one csv code block";

/**
 * Read a chart's data: its body (one Markdown table or one ```csv block) or the CSV file
 * named by `src`, which resolves against the directive's file (else `fallbackDir`).
 * `params` are the defaults-merged attributes.
 */
export function readChartSource(
  block: ComponentBlock,
  params: Record<string, string>,
  fallbackDir: string,
): ChartSource | ChartSourceError {
  const line = block.sourceLine;
  const hasBody = block.children.length > 0;
  const src = params.src;
  if (src !== undefined && src !== "") {
    if (hasBody) return { error: "chart has both src and a body; use one", line };
    const dir = block.sourceFile ? path.dirname(block.sourceFile) : fallbackDir;
    const file = path.resolve(dir, src);
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return { error: `cannot read '${src}'`, line };
    }
    const csv = parseCsv(text);
    if ("error" in csv) return { error: csv.error, line: csv.line, file };
    return {
      origin: "csv",
      columns: csv.header,
      rows: csv.rows,
      rowLines: csv.rowLines,
      file,
      line,
    };
  }
  if (!hasBody) {
    return { error: 'chart has no data: add a table, a csv code block, or src="file.csv"', line };
  }
  const [only, ...rest] = block.children;
  if (only?.type !== "text" || rest.length > 0) return { error: BODY_ERROR, line };
  return readBody(only.content, only.sourceLine, line);
}

function readBody(
  content: string,
  firstLine: number,
  line: number,
): ChartSource | ChartSourceError {
  const tokens = markdown.parse(content, {});
  const top = tokens.filter((t) => t.level === 0 && t.nesting !== -1);
  const head = top[0];
  if (top.length !== 1 || !head) return { error: BODY_ERROR, line };

  if (head.type === "fence") {
    if ((head.info ?? "").trim().split(/\s+/)[0] !== "csv") return { error: BODY_ERROR, line };
    // CSV line k (1-based) sits k lines below the opening fence.
    const fenceLine = firstLine + (head.map?.[0] ?? 0);
    const csv = parseCsv(head.content);
    if ("error" in csv) return { error: csv.error, line: fenceLine + csv.line };
    return {
      origin: "csv",
      columns: csv.header,
      rows: csv.rows,
      rowLines: csv.rowLines.map((l) => fenceLine + l),
      line,
    };
  }
  if (head.type !== "table_open") return { error: BODY_ERROR, line };

  const columns: string[] = [];
  const rows: string[][] = [];
  const rowLines: number[] = [];
  let inHead = false;
  let current: string[] | null = null;
  for (const t of tokens) {
    if (t.type === "thead_open") inHead = true;
    else if (t.type === "thead_close") inHead = false;
    else if (t.type === "tr_open") {
      current = [];
      if (!inHead) rowLines.push(firstLine + (t.map?.[0] ?? 0));
    } else if (t.type === "tr_close") {
      if (current && !inHead) rows.push(current);
      current = null;
    } else if (t.type === "inline" && current) {
      (inHead ? columns : current).push(t.content.trim());
    }
  }
  return { origin: "table", columns, rows, rowLines, line };
}
