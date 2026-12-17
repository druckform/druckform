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
  label: (id: string) => `tab:${sanitizeLabelId(id)}`,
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

// Splits the `\par\druckTableCheck\ifdruckTableNoBreak <fallback> \else <xltabular> \fi`
// wrapper.
const OPEN = "\\par\\druckTableCheck\\ifdruckTableNoBreak\n";
const split = (out: string) => {
  expect(out.startsWith(OPEN)).toBe(true);
  expect(out.endsWith("\\fi")).toBe(true);
  const i = out.indexOf("\n\\else\n");
  return {
    fallback: out.slice(OPEN.length, i),
    long: out.slice(i + "\n\\else\n".length, -"\n\\fi".length),
  };
};
const fallbackOf = async (el: BlockElement, ctx = baseCtx) => split(await run(el, ctx)).fallback;
const count = (s: string, sub: string) => s.split(sub).length - 1;

describe("block:table attributes", () => {
  it("uncaptioned, unclassed table renders exactly as before", async () => {
    expect(await fallbackOf(table())).toBe(PLAIN);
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
    const out = await fallbackOf(table({ attrs: { classes: [], caption: "C", id: "a_b" } }));
    const cap = `\\captionof{table}{C}\\label{tab:${sanitizeLabelId("a_b")}}`;
    expect(out).toContain(cap);
    expect(out.indexOf(cap)).toBeLessThan(out.indexOf("\\begin{tabularx}"));
    expect(out.startsWith("\\par\\medskip\\noindent\n\\begin{minipage}{\\linewidth}")).toBe(true);
    expect(out.endsWith("\\end{minipage}\\par\\medskip")).toBe(true);
  });

  it("caption without id has no label", async () => {
    const out = await fallbackOf(table({ attrs: { classes: [], caption: "C" } }));
    expect(out).toContain("\\captionof{table}{C}");
    expect(out).not.toContain("\\label");
  });

  it("leaves a gap between the caption and the table", async () => {
    const out = await fallbackOf(table({ attrs: { caption: "Cap", classes: [] } }));
    const i = out.indexOf("\\captionof{table}{Cap}");
    expect(out.slice(i).split("\n")[1]).toBe("\\vspace{4pt}");
    expect(out.indexOf("\\vspace{4pt}")).toBeLessThan(out.indexOf("\\begin{tabularx}"));
  });

  it("compact scopes \\small and a smaller arraystretch", async () => {
    const out = await fallbackOf(table({ attrs: { classes: ["compact"] } }));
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

  it("preamble loads xltabular and defines the long-table setup", async () => {
    const def = await loadComponent(path.join(DIR, "block-table.ts"), "");
    const pre = def.preamble as string;
    expect(pre).toContain("\\usepackage{xltabular}");
    expect(pre).toContain("\\makeatletter");
    expect(pre).toContain("\\newcommand{\\druckLongTableSetup}");
    expect(pre).toContain("\\setlength{\\LTpre}{\\medskipamount}");
    expect(pre).toContain("\\setlength{\\LTpost}{\\medskipamount}");
    expect(pre).toContain("\\setlength{\\LTcapwidth}{\\linewidth}");
    expect(pre).toContain("\\setlength{\\LTleft}{\\@totalleftmargin}");
    expect(pre).toContain("\\setlength{\\LTright}{\\fill}");
    expect(pre.indexOf("\\makeatother")).toBeGreaterThan(pre.indexOf("\\LTright"));
  });

  it("preamble: boxes and a list item's label line take the non-breaking table", async () => {
    const def = await loadComponent(path.join(DIR, "block-table.ts"), "");
    const pre = def.preamble as string;
    expect(pre).toContain("\\newif\\ifdruckTableNoBreak");
    const check = pre.slice(pre.indexOf("\\newcommand{\\druckTableCheck}"));
    expect(check).toContain("\\druckTableNoBreakfalse");
    expect(check).toContain("\\ifinner\\druckTableNoBreaktrue\\fi");
    expect(check).toContain("\\if@inlabel\\druckTableNoBreaktrue\\fi");
    expect(pre.indexOf("\\makeatother")).toBeGreaterThan(pre.indexOf("\\if@inlabel"));
  });

  it("preamble: a table right after a heading is kept with it", async () => {
    const def = await loadComponent(path.join(DIR, "block-table.ts"), "");
    const pre = def.preamble as string;
    // The setup notes \if@nobreak (true right after a heading) ...
    const setup = pre.slice(pre.indexOf("\\newcommand{\\druckLongTableSetup}"));
    expect(setup).toContain(
      "\\if@nobreak\\global\\druck@LTkeeptrue\\else\\global\\druck@LTkeepfalse\\fi",
    );
    // ... and just before longtable starts, a guard as tall as the first head
    // plus one row lets the page builder break before the heading.
    expect(pre).toContain(
      "\\def\\LT@echunk{\\druck@LTechunk\\futurelet\\druck@LTnext\\druck@LTkeepcheck}",
    );
    expect(pre).toContain("\\ifx\\druck@LTnext\\LT@start");
    expect(pre).toContain("\\penalty9999");
    expect(pre.indexOf("\\makeatother")).toBeGreaterThan(pre.indexOf("\\penalty9999"));
  });

  it("plain table: fallback branch is today's tabularx", async () => {
    const out = await run(table());
    expect(out.startsWith(OPEN)).toBe(true);
    expect(out).toContain(`${OPEN}${PLAIN}\n\\else`);
    expect(out.endsWith("\\fi")).toBe(true);
  });

  it("plain table: xltabular branch has first head, repeated head and last foot", async () => {
    const { long } = split(await run(table()));
    const order = [
      "\\begin{xltabular}{\\linewidth}{",
      "\\endfirsthead",
      "\\endhead",
      "\\bottomrule\n\\endlastfoot",
      "1 & 2 \\\\",
      "\\end{xltabular}",
    ].map((m) => long.indexOf(m));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(count(long, "\\textbf{A} & \\textbf{B} \\\\")).toBe(2);
    expect(long.startsWith("{\\druckLongTableSetup\n\\begin{xltabular}")).toBe(true);
    expect(long.endsWith("\\end{xltabular}}")).toBe(true);
  });

  it("captioned table: caption and label only in first head", async () => {
    const { fallback, long } = split(
      await run(table({ attrs: { classes: [], caption: "Costs", id: "costs" } })),
    );
    const cap = "\\caption{Costs}\\label{tab:costs}\\\\";
    expect(count(long, cap)).toBe(1);
    expect(long.indexOf(cap)).toBeLessThan(long.indexOf("\\endfirsthead"));
    expect(long).not.toContain("\\captionof");
    expect(fallback).toContain("\\captionof{table}{Costs}\\label{tab:costs}");
  });

  it("compact and widths apply in both branches", async () => {
    const { fallback, long } = split(
      await run(
        table({
          attrs: { classes: ["compact"], widths: [1, 3] },
          alignments: ["left", "left"],
        }),
      ),
    );
    for (const b of [fallback, long]) {
      expect(b).toContain("\\renewcommand{\\arraystretch}{0.85}");
      expect(b).toContain("\\hsize=0.5\\hsize");
      expect(b).toContain("\\hsize=1.5\\hsize");
    }
    expect(long).toContain("{\\small\\renewcommand{\\arraystretch}{0.85}\\druckLongTableSetup");
  });

  it("header cell with ref and code is emitted in both heads", async () => {
    const { fallback, long } = split(
      await run(table({ header: ["\\ref{tab:x} \\texttt{a}", "B"] })),
    );
    const cell = "\\textbf{\\ref{tab:x} \\texttt{a}}";
    expect(count(long, cell)).toBe(2);
    expect(count(fallback, cell)).toBe(1);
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
