import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadComponent } from "../../src/component/loader.js";
import { sanitizeLabelId } from "../../src/index.js";
import { isNumericCell as sourceIsNumeric } from "../../src/latex/table-attrs.js";
import type { BlockElement } from "../../src/sdk/types.js";

const DIR = path.resolve(import.meta.dirname, "../../templates/base/components");
const baseCtx = {
  token: (n: string) => `\\${n}`,
  style: { colors: {}, fonts: {}, spacing: {} },
  frontmatter: {} as Record<string, string>,
};
type Table = Extract<BlockElement, { kind: "table" }>;
const table = (over: Partial<Table> = {}): BlockElement => ({
  kind: "table",
  attrs: { classes: [] },
  alignments: ["left", "center"],
  header: ["A", "B"],
  rows: [["1", "2"]],
  ...over,
});
const run = async (el: BlockElement, ctx = baseCtx) => {
  const def = await loadComponent(path.join(DIR, "block-table.ts"), "");
  return def.render({}, "", ctx, el) as string;
};
// Output of the component before attributes existed, for the same element.
const PLAIN = [
  "\\begin{tabularx}{\\linewidth}{>{\\raggedright\\arraybackslash}X>{\\centering\\arraybackslash}X}",
  "\\toprule",
  "\\textbf{A} & \\textbf{B} \\\\",
  "\\midrule",
  "1 & 2 \\\\",
  "\\bottomrule",
  "\\end{tabularx}",
].join("\n");

describe("block:table attributes", () => {
  it("uncaptioned, unclassed table renders exactly as before", async () => {
    expect(await run(table())).toBe(PLAIN);
  });

  it("widths become hsize factors", async () => {
    const out = await run(
      table({ attrs: { classes: [], widths: [1, 3] }, alignments: ["left", "left"] }),
    );
    expect(out).toContain("\\hsize=0.5\\hsize");
    expect(out).toContain("\\hsize=1.5\\hsize");
  });

  it("formats factors with up to 4 decimals", async () => {
    const out = await run(
      table({
        attrs: { classes: [], widths: [1, 2, 3] },
        alignments: [null, null, null],
        header: ["A", "B", "C"],
        rows: [["1", "2", "3"]],
      }),
    );
    expect(out).toContain("\\hsize=0.5\\hsize");
    expect(out).toContain("\\hsize=1\\hsize");
    expect(out).toContain("\\hsize=1.5\\hsize");
    const out2 = await run(table({ attrs: { classes: [], widths: [1, 2] } }));
    expect(out2).toContain("\\hsize=0.6667\\hsize");
    expect(out2).toContain("\\hsize=1.3333\\hsize");
  });

  it("caption and id produce a captionof + label in one minipage before the table", async () => {
    const out = await run(table({ attrs: { classes: [], caption: "C", id: "a_b" } }));
    const cap = `\\captionof{table}{C}\\label{tab:${sanitizeLabelId("a_b")}}`;
    expect(out).toContain(cap);
    expect(out.indexOf(cap)).toBeLessThan(out.indexOf("\\begin{tabularx}"));
    expect(out.startsWith("\\par\\medskip\\noindent\n\\begin{minipage}{\\linewidth}")).toBe(true);
    expect(out.endsWith("\\end{minipage}\\par\\medskip")).toBe(true);
  });

  it("caption without id has no label", async () => {
    const out = await run(table({ attrs: { classes: [], caption: "C" } }));
    expect(out).toContain("\\captionof{table}{C}");
    expect(out).not.toContain("\\label");
  });

  it("leaves a gap between the caption and the table", async () => {
    const out = await run(table({ attrs: { caption: "Cap", classes: [] } }));
    const i = out.indexOf("\\captionof{table}{Cap}");
    expect(out.slice(i).split("\n")[1]).toBe("\\vspace{4pt}");
    expect(out.indexOf("\\vspace{4pt}")).toBeLessThan(out.indexOf("\\begin{tabularx}"));
  });

  it("compact scopes \\small and a smaller arraystretch", async () => {
    const out = await run(table({ attrs: { classes: ["compact"] } }));
    expect(out).toContain("\\small");
    expect(out).toMatch(/\\renewcommand\{\\arraystretch\}\{0\.\d+\}/);
    // \noindent keeps the paragraph start from adding \parindent (overflow).
    expect(out.startsWith("\\noindent{\\small")).toBe(true);
    expect(out.trimEnd().endsWith("}")).toBe(true);
  });

  const numeric = (over: Partial<Table> = {}) =>
    table({
      alignments: [null, null, "left"],
      header: ["A", "B", "C"],
      rows: [
        ["82,0 \\%", "Alpha", "1"],
        ["", "1", "2"],
      ],
      ...over,
    });
  const RIGHT = ">{\\raggedleft\\arraybackslash}X";
  const LEFT = ">{\\raggedright\\arraybackslash}X";

  it("numeric class right-aligns numeric columns with default alignment only", async () => {
    const out = await run(numeric({ attrs: { classes: ["numeric"] } }));
    expect(out).toContain(`{${RIGHT}${LEFT}${LEFT}}`);
  });

  it("frontmatter table-numeric-align enables numeric alignment", async () => {
    const out = await run(numeric(), {
      ...baseCtx,
      frontmatter: { "table-numeric-align": "true" },
    });
    expect(out).toContain(`{${RIGHT}${LEFT}${LEFT}}`);
  });

  it("without class or frontmatter nothing is right-aligned", async () => {
    const out = await run(numeric());
    expect(out).toContain(`{${LEFT}${LEFT}${LEFT}}`);
  });

  it("an all-empty column is not numeric", async () => {
    const out = await run(
      table({
        attrs: { classes: ["numeric"] },
        alignments: [null, null],
        rows: [["", "1"]],
      }),
    );
    expect(out).toContain(`{${LEFT}${RIGHT}}`);
  });

  it("preamble loads capt-of", async () => {
    const def = await loadComponent(path.join(DIR, "block-table.ts"), "");
    expect(def.preamble).toContain("\\usepackage{capt-of}");
  });
});

describe("isNumericCell copies agree", async () => {
  const mod = (await import(path.join(DIR, "block-table.ts"))) as {
    isNumericCell: (s: string) => boolean;
  };
  const yes = [
    "82,0 %",
    "1.234",
    "-5",
    "268 T€",
    "12 $",
    "1 234",
    "1'234",
    "1 234,5 €",
    "1\u2009234",
    "1\u202F234",
    "1\u00A0234",
  ];
  const no = ["n/a", "Alpha", "v2", ""];
  it.each([...yes, ...no])("agrees on %j", (s) => {
    expect(mod.isNumericCell(s)).toBe(sourceIsNumeric(s));
    expect(mod.isNumericCell(s)).toBe(yes.includes(s));
  });
  it("accepts escaped specials as emitted in inline LaTeX", () => {
    expect(mod.isNumericCell("82,0 \\%")).toBe(true);
    expect(mod.isNumericCell("12 \\$")).toBe(true);
  });
});
