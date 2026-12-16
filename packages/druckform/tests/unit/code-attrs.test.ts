import { describe, expect, it } from "vitest";
import { codeOptions, parseFenceInfo, parseLineRange, parseLineSet } from "../../src/code/attrs.js";

describe("parseFenceInfo", () => {
  it("splits the language from a trailing attribute group", () => {
    expect(parseFenceInfo("python")).toEqual({ language: "python", attrs: {} });
    expect(parseFenceInfo('python {highlight="3,5-7" numbers}')).toEqual({
      language: "python",
      attrs: { highlight: "3,5-7", numbers: "true" },
    });
    expect(parseFenceInfo("{numbers}")).toEqual({ language: null, attrs: { numbers: "true" } });
    expect(parseFenceInfo("")).toEqual({ language: null, attrs: {} });
  });

  it("ignores attributes without braces, as other tools write them", () => {
    expect(parseFenceInfo('js title="app.js"')).toEqual({ language: "js", attrs: {} });
  });

  it("leaves a language-less group with unknown keys alone (R Markdown, Quarto chunks)", () => {
    expect(parseFenceInfo("{r}")).toEqual({ language: null, attrs: {} });
    expect(parseFenceInfo("{python echo=false}")).toEqual({ language: null, attrs: {} });
    expect(parseFenceInfo("{numbers start=3}")).toEqual({
      language: null,
      attrs: { numbers: "true", start: "3" },
    });
  });
});

describe("parseLineSet", () => {
  it("reads numbers and ranges", () => {
    expect(parseLineSet("3,5-7")).toEqual([3, 5, 6, 7]);
    expect(parseLineSet(" 7, 3 ,3")).toEqual([3, 7]);
  });
  it.each(["", "x", "3-", "7-5", "0", "3,,4"])("rejects %j", (bad) => {
    expect(parseLineSet(bad)).toHaveProperty("error");
  });
});

describe("parseLineRange", () => {
  it("reads closed and open ranges", () => {
    expect(parseLineRange("10-40")).toEqual({ from: 10, to: 40 });
    expect(parseLineRange("10-")).toEqual({ from: 10 });
    expect(parseLineRange("-20")).toEqual({ from: 1, to: 20 });
  });
  it.each(["", "a-b", "40-10", "0-3"])("rejects %j", (bad) => {
    expect(parseLineRange(bad)).toHaveProperty("error");
  });
});

describe("codeOptions", () => {
  const fence = { kind: "fence" as const, lineCount: 10, firstLine: 1, hasLines: false };
  const file = { kind: "file" as const, lineCount: 31, firstLine: 10, hasLines: true };

  it("defaults: no numbers, no marks", () => {
    expect(codeOptions({}, fence)).toEqual({
      options: { highlight: [], numbers: false, firstLine: 1 },
      issues: [],
    });
  });

  it("switches numbers on for marked lines unless told otherwise", () => {
    expect(codeOptions({ highlight: "3" }, fence).options.numbers).toBe(true);
    expect(codeOptions({ highlight: "3", numbers: "false" }, fence).options.numbers).toBe(false);
  });

  it("counts marked lines from start", () => {
    expect(codeOptions({ start: "10", highlight: "12" }, fence).options).toEqual({
      highlight: [12],
      numbers: true,
      firstLine: 10,
    });
  });

  it("reports bad values", () => {
    expect(codeOptions({ highlight: "12" }, fence).issues).toEqual([
      { severity: "error", message: "highlight: line 12 is outside the code (lines 1-10)" },
    ]);
    expect(codeOptions({ highlight: "x" }, fence).issues[0]?.message).toBe(
      "highlight: 'x' is not a list of line numbers and ranges (e.g. 3,5-7)",
    );
    expect(codeOptions({ numbers: "yes" }, fence).issues[0]?.message).toBe(
      "numbers must be true or false",
    );
    expect(codeOptions({ start: "0" }, fence).issues[0]?.message).toBe(
      "start must be a whole number of 1 or more",
    );
    expect(codeOptions({ title: "a" }, fence).issues[0]?.message).toBe(
      "unknown attribute 'title' (known: highlight, numbers, start)",
    );
  });

  it("numbers file excerpts by default and has no start", () => {
    expect(codeOptions({ src: "a.py", lines: "10-40" }, file).options).toEqual({
      highlight: [],
      numbers: true,
      firstLine: 10,
    });
    expect(codeOptions({ src: "a.py", start: "3" }, file).issues[0]?.message).toBe(
      "unknown attribute 'start' (known: src, lang, lines, highlight, numbers)",
    );
  });
});
