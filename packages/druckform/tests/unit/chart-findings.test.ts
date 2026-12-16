import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chartFindings } from "../../src/parse/chart-findings.js";
import { parseDocument } from "../../src/parse/parser.js";
import { type ComponentMap, filterVisible } from "../../src/parse/visibility.js";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "chart-findings-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function component(name: string, defaults: Record<string, string> = {}, chartData = true) {
  return {
    def: {
      meta: { name, description: "", acceptsChildren: true, ...(chartData && { chartData }) },
    },
    defaults,
  };
}
const CHART = { chart: component("chart") } as unknown as ComponentMap;

function doc(src: string, files: Record<string, string> = {}) {
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  const file = path.join(dir, "index.md");
  fs.writeFileSync(file, src);
  return parseDocument(file);
}

const TABLE = "| A | V |\n|---|---|\n| x | 1 |\n";

describe("chartFindings", () => {
  it("reports data errors with the root-relative file and row line", () => {
    const d = doc(`# T\n\n:::chart{type=bar}\n| A | V |\n|---|---|\n| x | abc |\n:::\n`);
    expect(chartFindings(d, CHART, {})).toEqual([
      {
        severity: "error",
        component: "chart",
        message: "V: 'abc' is not a number",
        file: "index.md",
        line: 6,
      },
    ]);
  });

  it("uses numberformat from lang", () => {
    const d = doc(`:::chart{type=bar}\n| A | V |\n|---|---|\n| x | 1,5 |\n:::\n`);
    expect(chartFindings(d, CHART, { lang: "de" })).toEqual([]);
    expect(chartFindings(d, CHART, {})).toHaveLength(1);
  });

  it("reports a src CSV row with the CSV file", () => {
    const d = doc(`![[sub/part]]\n`, {
      "sub/part.md": '::chart{type=bar src="d.csv"}\n',
      "sub/d.csv": "A,V\nx,oops\n",
    });
    expect(chartFindings(d, CHART, {})).toEqual([
      expect.objectContaining({ file: "sub/d.csv", line: 2, message: "V: 'oops' is not a number" }),
    ]);
  });

  it("validates an alias with its defaults applied", () => {
    const comps = { ...CHART, kpi: component("chart", { type: "pie" }) } as unknown as ComponentMap;
    const d = doc(`:::kpi\n| A | V | W |\n|---|---|---|\n| x | 1 | 2 |\n:::\n`);
    expect(chartFindings(d, comps, {}).map((f) => f.message)).toEqual([
      "a pie chart needs exactly one value column (has 2: V, W); choose one with y=",
    ]);
  });

  it("rejects a chart component that does not accept chart data", () => {
    const comps = { chart: component("chart", {}, false) } as unknown as ComponentMap;
    const d = doc(`:::chart{type=bar}\n${TABLE}:::\n`);
    expect(chartFindings(d, comps, {})).toEqual([
      expect.objectContaining({
        message: "the 'chart' component must be a TypeScript component that accepts chart data",
        line: 1,
      }),
    ]);
  });

  it("finds nothing in a chart the profile hides", () => {
    const d = doc(`:::internal\n:::chart{type=bar}\n| A | V |\n|---|---|\n| x | abc |\n:::\n:::\n`);
    const visible = filterVisible(d.nodes, { profile: "client", includeDrafts: false }, CHART);
    expect(chartFindings({ ...d, nodes: visible }, CHART, {})).toEqual([]);
  });

  it("rejects unknown colour tokens when the style's tokens are known", () => {
    const d = doc(`:::chart{type=bar colors="accent, nope"}\n${TABLE}:::\n`);
    expect(chartFindings(d, CHART, {}, new Set(["accent"])).map((f) => f.message)).toEqual([
      "colors: no colour token 'nope' in the style",
    ]);
    expect(chartFindings(d, CHART, {})).toEqual([]);
  });

  it("rejects a captioned chart inside a figure", () => {
    const comps = { ...CHART, figure: component("figure", {}, false) } as unknown as ComponentMap;
    const d = doc(`:::figure{caption="F"}\n:::chart{type=bar caption="C"}\n${TABLE}:::\n:::\n`);
    expect(chartFindings(d, comps, {}).map((f) => f.message)).toEqual([
      "chart with its own caption inside a figure: remove one caption",
    ]);
    const ok = doc(`:::figure{caption="F"}\n:::chart{type=bar}\n${TABLE}:::\n:::\n`);
    expect(chartFindings(ok, comps, {})).toEqual([]);
  });
});
