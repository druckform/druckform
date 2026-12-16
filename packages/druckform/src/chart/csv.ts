export type CsvResult =
  | { header: string[]; rows: string[][]; rowLines: number[] }
  | { error: string; line: number };

/** Fields of one CSV line, or undefined when a quoted field is not closed on that line. */
function splitLine(line: string, delim: string): string[] | undefined {
  const fields: string[] = [];
  let i = 0;
  for (;;) {
    let field = "";
    if (line[i] === '"') {
      i++;
      for (;;) {
        if (i >= line.length) return undefined;
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        field += line[i];
        i++;
      }
      // Anything between the closing quote and the delimiter is kept as written.
      while (i < line.length && line[i] !== delim) field += line[i++];
    } else {
      while (i < line.length && line[i] !== delim) field += line[i++];
    }
    fields.push(field.trim());
    if (i >= line.length) return fields;
    i++; // skip the delimiter
  }
}

/** Whether `line` contains `ch` outside double quotes. */
function hasUnquoted(line: string, ch: string): boolean {
  let quoted = false;
  for (const c of line) {
    if (c === '"') quoted = !quoted;
    else if (c === ch && !quoted) return true;
  }
  return false;
}

/**
 * Parse CSV text: first non-blank line is the header; delimiter `;` when the header has
 * one outside quotes, else `,`. Double-quoted fields (RFC 4180 quoting, one line per
 * record). Blank lines are skipped; `rowLines` are 1-based lines in `text`.
 */
export function parseCsv(text: string): CsvResult {
  const lines = text
    .replace(/^﻿/, "")
    .split("\n")
    .map((l) => l.replace(/\r$/, ""));
  const headerIdx = lines.findIndex((l) => l.trim() !== "");
  if (headerIdx < 0) return { error: "CSV has no header line", line: 1 };
  const headerLine = lines[headerIdx] ?? "";
  const delim = hasUnquoted(headerLine, ";") ? ";" : ",";
  const header = splitLine(headerLine, delim);
  if (!header) return { error: "unterminated quoted field", line: headerIdx + 1 };
  const rows: string[][] = [];
  const rowLines: number[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") continue;
    const fields = splitLine(line, delim);
    if (!fields) return { error: "unterminated quoted field", line: i + 1 };
    if (fields.length !== header.length) {
      const n = fields.length;
      let error = `row has ${n} field${n === 1 ? "" : "s"}, the header has ${header.length}`;
      // The usual cause: a decimal comma in a comma-separated file.
      if (n > header.length && delim === ",") {
        error += '; if a value contains the delimiter, put it in double quotes ("1,5")';
      }
      return { error, line: i + 1 };
    }
    rows.push(fields);
    rowLines.push(i + 1);
  }
  return { header, rows, rowLines };
}
