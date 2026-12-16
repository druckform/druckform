import { describe, expect, it } from "vitest";
import { parseChartNumber } from "../../src/chart/numbers.js";

describe("parseChartNumber", () => {
  it.each([
    ["12", "point", 12],
    [" -3.5 ", "point", -3.5],
    ["+5", "point", 5],
    ["−2", "point", -2],
    ["45%", "point", 45],
    ["0.125", "point", 0.125],
    ["0,125", "comma", 0.125],
    ["-1,5", "comma", -1.5],
  ] as const)("reads %j (%s)", (text, fmt, value) => {
    expect(parseChartNumber(text, fmt)).toEqual({ value });
  });

  it("reads an empty cell as empty", () => {
    expect(parseChartNumber("  ", "point")).toEqual({ empty: true });
  });

  it("rejects a comma in a decimal-point document", () => {
    const r = parseChartNumber("1,000", "point");
    expect(r).toEqual({ error: expect.stringContaining("write 1000") });
    expect("error" in r && r.error).toContain("'1,000' is not a number");
  });

  it("rejects a point in a decimal-comma document", () => {
    expect(parseChartNumber("1.000", "comma")).toEqual({
      error: expect.stringContaining("write 1000 or 1,0"),
    });
  });

  it.each([
    ["1.234,5", "comma"],
    ["1e3", "point"],
    ["€5", "point"],
    ["1 000", "point"],
    ["abc", "point"],
    ["1.", "point"],
  ] as const)("rejects %j", (text, fmt) => {
    expect(parseChartNumber(text, fmt)).toEqual({ error: expect.any(String) });
  });
});

describe("parseChartNumber: range", () => {
  it("rejects a number too large to draw", () => {
    expect(parseChartNumber("9".repeat(400), "point")).toEqual({
      error: `'${"9".repeat(400)}' is too large`,
    });
  });
});
