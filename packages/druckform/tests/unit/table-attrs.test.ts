import { describe, expect, it } from "vitest";
import { attrLineContent, isNumericCell, readTableAttrs } from "../../src/latex/table-attrs.js";

describe("attrLineContent", () => {
  it("extracts a single brace block", () => {
    expect(attrLineContent('{caption="X" #t}')).toBe('caption="X" #t');
    expect(attrLineContent('{caption="Set {a,b}"}')).toBe('caption="Set {a,b}"');
  });
  it("rejects other text", () => {
    expect(attrLineContent("text {x}")).toBeUndefined();
    expect(attrLineContent("{a} {b}")).toBeUndefined();
  });
});

describe("readTableAttrs", () => {
  it("reads all attributes", () => {
    expect(readTableAttrs('caption="C" #t widths="1,3" .compact .x', 2)).toEqual({
      attrs: { caption: "C", id: "t", widths: [1, 3], classes: ["compact", "x"] },
      problems: [],
    });
  });
  it("rejects a wrong number of widths", () => {
    const r = readTableAttrs('widths="1,2,3"', 2);
    expect(r.attrs.widths).toBeUndefined();
    expect(r.problems).toEqual([
      { severity: "error", message: "widths has 3 values but the table has 2 columns" },
    ]);
  });
  it("rejects non-positive widths", () => {
    for (const w of ["1,0", "1,a"]) {
      const r = readTableAttrs(`widths="${w}"`, 2);
      expect(r.attrs.widths).toBeUndefined();
      expect(r.problems).toEqual([
        { severity: "error", message: `widths must be positive numbers: '${w}'` },
      ]);
    }
  });
  it("warns on id without caption and on unknown attributes", () => {
    expect(readTableAttrs("#t", 2).problems).toEqual([
      {
        severity: "warning",
        message: "table id 't' has no caption, so it has no number to reference",
      },
    ]);
    expect(readTableAttrs("foo=1", 2).problems).toEqual([
      { severity: "warning", message: "unknown table attribute 'foo'" },
    ]);
  });
});

describe("isNumericCell", () => {
  it("detects numbers with units", () => {
    for (const s of [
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
    ])
      expect(isNumericCell(s)).toBe(true);
    for (const s of ["n/a", "Alpha", "v2", ""]) expect(isNumericCell(s)).toBe(false);
  });
});
