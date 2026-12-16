import path from "node:path";
import { describe, expect, it } from "vitest";
import { readChartSource } from "../../src/chart/source.js";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import type { ASTNode, ComponentBlock } from "../../src/sdk/types.js";

const CHARTS = path.resolve(import.meta.dirname, "../fixtures/documents/charts");

function firstChart(nodes: ASTNode[]): ComponentBlock {
  for (const n of nodes) {
    if (n.type !== "component") continue;
    if (n.block.name === "chart") return n.block;
    const inner = (() => {
      try {
        return firstChart(n.block.children);
      } catch {
        return undefined;
      }
    })();
    if (inner) return inner;
  }
  throw new Error("no chart");
}

const chartOf = (src: string) => firstChart(parseMarkdownString(src).nodes);
const read = (src: string) => {
  const b = chartOf(src);
  return readChartSource(b, b.params, CHARTS);
};

describe("readChartSource", () => {
  it("reads a table body with raw cells and row lines", () => {
    const r = read(
      "# T\n\n:::chart{type=bar}\n| Area | High |\n|---|---|\n| **Net** | 3 |\n| Id | 1,5 |\n:::\n",
    );
    expect(r).toEqual({
      origin: "table",
      columns: ["Area", "High"],
      rows: [
        ["**Net**", "3"],
        ["Id", "1,5"],
      ],
      rowLines: [6, 7],
      line: 3,
    });
  });

  it("reads a csv code block verbatim", () => {
    const r = read(":::chart{type=line}\n```csv\nMonth;Open\n<!-- x -->;1\n\nFeb;2\n```\n:::\n");
    expect(r).toEqual({
      origin: "csv",
      columns: ["Month", "Open"],
      rows: [
        ["<!-- x -->", "1"],
        ["Feb", "2"],
      ],
      rowLines: [4, 6],
      line: 1,
    });
  });

  it("reads src relative to the included file", () => {
    const b = firstChart(parseDocument(path.join(CHARTS, "include.md")).nodes);
    const r = readChartSource(b, b.params, CHARTS);
    expect(r).toEqual({
      origin: "csv",
      columns: ["Area", "High", "Low"],
      rows: [
        ["Network", "3", "2"],
        ["Identity", "1", "6"],
      ],
      rowLines: [2, 3],
      line: 3,
      file: path.join(CHARTS, "sub/data.csv"),
    });
  });

  it("maps a CSV error in a code block to the document line", () => {
    expect(read(":::chart{type=line}\n```csv\na,b\n1,5,2\n```\n:::\n")).toEqual({
      error: expect.stringContaining("row has 3 fields"),
      line: 4,
    });
  });

  it("reports a CSV file error with the file and its line", () => {
    expect(read('::chart{type=line src="bad.csv"}\n')).toEqual({
      error: expect.stringContaining("row has 3 fields"),
      line: 2,
      file: path.join(CHARTS, "bad.csv"),
    });
  });

  it.each([
    [
      ':::chart{type=bar src="x.csv"}\n| a |\n|---|\n| 1 |\n:::\n',
      "chart has both src and a body; use one",
    ],
    [
      ":::chart{type=bar}\nIntro.\n\n| a |\n|---|\n| 1 |\n:::\n",
      "chart body must be exactly one Markdown table or one csv code block",
    ],
    [
      ":::chart{type=bar}\n```json\n{}\n```\n:::\n",
      "chart body must be exactly one Markdown table or one csv code block",
    ],
    ["::chart{type=bar}\n", 'chart has no data: add a table, a csv code block, or src="file.csv"'],
    ['::chart{type=bar src="missing.csv"}\n', "cannot read 'missing.csv'"],
  ])("rejects %j", (src, error) => {
    expect(read(src)).toMatchObject({ error, line: 1 });
  });
});
