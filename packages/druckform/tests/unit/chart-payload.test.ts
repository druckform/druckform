import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
let base: ResolvedTemplate;
let withAlias: ResolvedTemplate;
let userDir: string;

beforeAll(async () => {
  base = await resolveTemplate("base", loadAllTemplates(BUNDLED, undefined));
  userDir = fs.mkdtempSync(path.join(os.tmpdir(), "chart-alias-"));
  fs.mkdirSync(path.join(userDir, "kpis"));
  fs.writeFileSync(
    path.join(userDir, "kpis/template.yaml"),
    "name: kpis\nextends: base\ndescription: test\ncomponents:\n  kpi:\n    extends: base.chart\n    defaults:\n      type: bar\n",
  );
  withAlias = await resolveTemplate("kpis", loadAllTemplates(BUNDLED, userDir));
});
afterAll(() => fs.rmSync(userDir, { recursive: true, force: true }));

function body(md: string, template = base): string {
  const tex = composeDocument(parseMarkdownString(md), template, style, new Map(), "/a").tex;
  return tex.slice(tex.indexOf("\\begin{document}"));
}

const TABLE = "| *Area* | High |\n|---|---|\n| **Net** | 3 |\n";

describe("chart payload", () => {
  it("wraps a captioned chart in a figure and does not print the table", () => {
    const tex = body(`:::chart{type=bar caption="C" id=c}\n${TABLE}:::\n`);
    expect(tex).toContain("\\begin{figure}");
    expect(tex).toContain("\\caption{C}");
    expect(tex).toContain("\\label{fig:c}");
    expect(tex).not.toContain("tabularx");
  });

  it("centres an uncaptioned chart without a float", () => {
    const tex = body(`:::chart{type=bar}\n${TABLE}:::\n`);
    expect(tex).toContain("\\begin{center}");
    expect(tex).not.toContain("\\begin{figure}");
  });

  it("prints the data table with show-data, Markdown in table cells rendered", () => {
    const tex = body(`:::chart{type=bar show-data}\n${TABLE}:::\n`);
    expect(tex).toContain("\\textbf{Net}");
    expect(tex).toContain("\\textit{Area}");
  });

  it("reads a chart's data with its own numberformat and prints with the document's", () => {
    const md =
      "---\nlang: de\n---\n\n:::chart{type=bar numberformat=point}\n| A | V |\n|---|---|\n| a | 1.5 |\n:::\n";
    const tex = body(md);
    expect(tex).toContain("(1,1.5)");
    expect(tex).toContain("/pgf/number format/use comma");
  });

  it("escapes CSV cells instead of reading them as Markdown", () => {
    const tex = body(":::chart{type=bar show-data}\n```csv\n*Area*,High\nNet,3\n```\n:::\n");
    expect(tex).toContain("*Area*");
    expect(tex).not.toContain("\\textit{Area}");
  });

  it("gives an alias of chart the payload, with its defaults", () => {
    const tex = body(`:::kpi{caption="K"}\n${TABLE}:::\n`, withAlias);
    expect(tex).toContain("\\caption{K}");
    expect(tex).not.toContain("tabularx");
  });
});
