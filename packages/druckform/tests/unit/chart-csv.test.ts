import { describe, expect, it } from "vitest";
import { parseCsv } from "../../src/chart/csv.js";

describe("parseCsv", () => {
  it("reads comma-separated rows with their lines", () => {
    expect(parseCsv("a,b\n1,2\n3,4")).toEqual({
      header: ["a", "b"],
      rows: [
        ["1", "2"],
        ["3", "4"],
      ],
      rowLines: [2, 3],
    });
  });

  it("detects ; from the header line", () => {
    expect(parseCsv("a;b\n1,5;2")).toMatchObject({ header: ["a", "b"], rows: [["1,5", "2"]] });
  });

  it("reads quoted fields with delimiters and doubled quotes", () => {
    expect(parseCsv('a,b\n"1,5","say ""hi"""')).toMatchObject({ rows: [["1,5", 'say "hi"']] });
  });

  it("strips a BOM and \\r, skips blank lines", () => {
    expect(parseCsv("﻿a,b\r\n\r\n1,2\r\n\n3,4\n")).toEqual({
      header: ["a", "b"],
      rows: [
        ["1", "2"],
        ["3", "4"],
      ],
      rowLines: [3, 5],
    });
  });

  it("explains quoting when a row has too many fields", () => {
    const r = parseCsv("a,b\n1,5,2");
    expect(r).toEqual({
      error:
        'row has 3 fields, the header has 2; if a value contains the delimiter, put it in double quotes ("1,5")',
      line: 2,
    });
  });

  it("rejects a row with too few fields", () => {
    expect(parseCsv("a,b\n1")).toEqual({ error: "row has 1 field, the header has 2", line: 2 });
  });

  it("rejects empty input", () => {
    expect(parseCsv("\n  \n")).toEqual({ error: "CSV has no header line", line: 1 });
  });

  it("rejects an unterminated quote", () => {
    expect(parseCsv('a,b\n"1,2')).toEqual({ error: "unterminated quoted field", line: 2 });
  });
});
