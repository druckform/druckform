import { describe, expect, it } from "vitest";
import type { ChartSource } from "../../src/chart/source.js";
import { resolveChartColumns, validateChart } from "../../src/chart/validate.js";
import { chartWords } from "../../src/chart/words.js";

/** A table-origin source whose rows start on line 10. */
function src(columns: string[], rows: string[][]): ChartSource {
  return { origin: "table", columns, rows, rowLines: rows.map((_, i) => 10 + i), line: 3 };
}
const EN = { numberFormat: "point" as const };
const DE = { numberFormat: "comma" as const, lang: "de" };
const messages = (issues: { message: string }[]) => issues.map((i) => i.message);

const BAR = src(
  ["Area", "High", "Low"],
  [
    ["Net", "3", "2"],
    ["Id", "1", "6"],
  ],
);

describe("validateChart", () => {
  it("accepts a valid bar chart", () => {
    expect(validateChart({ type: "bar" }, BAR, EN)).toEqual([]);
  });

  it("requires a known type", () => {
    const want = "type must be one of bar, line, pie, scatter, radar, risk-matrix, waterfall";
    expect(validateChart({}, BAR, EN)).toEqual([{ severity: "error", message: want, line: 3 }]);
    expect(messages(validateChart({ type: "donut" }, BAR, EN))).toEqual([want]);
  });

  it("names an unknown x or y column", () => {
    expect(messages(validateChart({ type: "bar", x: "Foo" }, BAR, EN))).toEqual([
      "no column 'Foo' (columns: Area, High, Low)",
    ]);
    expect(messages(validateChart({ type: "bar", y: "High, Bar" }, BAR, EN))).toEqual([
      "no column 'Bar' (columns: Area, High, Low)",
    ]);
  });

  it("matches column names ignoring case and spaces", () => {
    expect(validateChart({ type: "bar", x: " area ", y: "high" }, BAR, EN)).toEqual([]);
  });

  it("reports a non-numeric value cell with its row line and column", () => {
    const s = src(
      ["A", "V"],
      [
        ["x", "1"],
        ["y", "1,000"],
      ],
    );
    expect(validateChart({ type: "bar" }, s, EN)).toEqual([
      {
        severity: "error",
        message: expect.stringMatching(/^V: '1,000' is not a number; .*write 1000/),
        line: 11,
      },
    ]);
  });

  it("reports a CSV-file cell with the file", () => {
    const s: ChartSource = { ...src(["A", "V"], [["x", "abc"]]), origin: "csv", file: "/d/x.csv" };
    expect(validateChart({ type: "bar" }, s, EN)).toEqual([
      expect.objectContaining({ line: 10, file: "/d/x.csv" }),
    ]);
  });

  it("allows empty cells in bar, line and scatter only", () => {
    const s = src(
      ["A", "V"],
      [
        ["x", ""],
        ["y", "2"],
        ["z", "3"],
      ],
    );
    for (const type of ["bar", "line"]) expect(validateChart({ type }, s, EN)).toEqual([]);
    for (const type of ["pie", "radar", "waterfall"]) {
      expect(messages(validateChart({ type }, s, EN))).toEqual([
        `V: empty cell (a ${type} chart needs a value in every row)`,
      ]);
    }
  });

  it("pie: exactly one value column, no negative values", () => {
    expect(messages(validateChart({ type: "pie" }, BAR, EN))).toEqual([
      "a pie chart needs exactly one value column (has 2: High, Low); choose one with y=",
    ]);
    expect(validateChart({ type: "pie", y: "Low" }, BAR, EN)).toEqual([]);
    const neg = src(["A", "V"], [["x", "-3"]]);
    expect(messages(validateChart({ type: "pie" }, neg, EN))).toEqual([
      "V: a pie chart cannot show negative values ('-3')",
    ]);
  });

  it("radar needs at least 3 rows", () => {
    expect(messages(validateChart({ type: "radar" }, BAR, EN))).toEqual([
      "a radar chart needs at least 3 rows (has 2)",
    ]);
  });

  it("scatter: numeric x and a known label column", () => {
    const s = src(["Name", "X", "Y"], [["a", "1", "2"]]);
    expect(validateChart({ type: "scatter", x: "X", y: "Y", label: "Name" }, s, EN)).toEqual([]);
    expect(messages(validateChart({ type: "scatter", x: "Name", y: "Y" }, s, EN))).toEqual([
      "Name: 'a' is not a number",
    ]);
    expect(
      messages(validateChart({ type: "scatter", x: "X", y: "Y", label: "Nope" }, s, EN)),
    ).toEqual(["no column 'Nope' (columns: Name, X, Y)"]);
  });

  describe("risk-matrix", () => {
    const RISK = src(
      ["ID", "Risk", "Likelihood", "Impact"],
      [
        ["R1", "VPN", "4", "5"],
        ["R2", "Admins", "3", "4"],
      ],
    );

    it("accepts the default columns", () => {
      expect(validateChart({ type: "risk-matrix" }, RISK, EN)).toEqual([]);
      expect(resolveChartColumns({ type: "risk-matrix" }, RISK, chartWords(undefined))).toEqual({
        x: 1,
        y: [],
        id: 0,
        likelihood: 2,
        impact: 3,
      });
    });

    it("finds German column names under lang de", () => {
      const s = src(
        ["ID", "Risiko", "Eintrittswahrscheinlichkeit", "Auswirkung"],
        [["R1", "VPN", "4", "5"]],
      );
      expect(validateChart({ type: "risk-matrix" }, s, DE)).toEqual([]);
      expect(messages(validateChart({ type: "risk-matrix" }, s, EN))).toEqual([
        "a risk matrix needs a likelihood column (Likelihood) and an impact column (Impact), or name them with likelihood= and impact=",
      ]);
    });

    it("values must be integers within 1..levels", () => {
      const s = src(["Risk", "Likelihood", "Impact"], [["a", "6", "2,5"]]);
      expect(messages(validateChart({ type: "risk-matrix" }, s, DE))).toEqual([
        "Likelihood: 6 is not a whole number from 1 to 5",
        "Impact: 2,5 is not a whole number from 1 to 5",
      ]);
      expect(
        validateChart(
          { type: "risk-matrix", levels: "6" },
          src(["Risk", "Likelihood", "Impact"], [["a", "6", "1"]]),
          EN,
        ),
      ).toEqual([]);
    });

    it("level labels must match levels; x-axis must be impact or likelihood", () => {
      expect(
        messages(validateChart({ type: "risk-matrix", "likelihood-labels": "a,b" }, RISK, EN)),
      ).toEqual(["likelihood-labels has 2 entries; levels is 5"]);
      expect(messages(validateChart({ type: "risk-matrix", "x-axis": "up" }, RISK, EN))).toEqual([
        "x-axis must be 'impact' or 'likelihood'",
      ]);
    });
  });

  describe("waterfall", () => {
    it("accepts total rows after the first, in the document language", () => {
      const s = src(
        ["Step", "H"],
        [
          ["Start", "120"],
          ["Add", "35"],
          ["End", "Summe"],
        ],
      );
      expect(validateChart({ type: "waterfall" }, s, DE)).toEqual([]);
      expect(messages(validateChart({ type: "waterfall" }, s, EN))).toEqual([
        "H: 'Summe' is not a number",
      ]);
    });

    it("rejects total in the first row", () => {
      const s = src(
        ["Step", "H"],
        [
          ["Start", "total"],
          ["Add", "35"],
        ],
      );
      expect(messages(validateChart({ type: "waterfall" }, s, EN))).toEqual([
        "a waterfall cannot start with a total row",
      ]);
    });
  });

  it("checks legend and numeric attributes", () => {
    expect(messages(validateChart({ type: "bar", legend: "top" }, BAR, EN))).toEqual([
      "legend must be one of auto, none, right, below",
    ]);
    expect(messages(validateChart({ type: "bar", height: "2" }, BAR, EN))).toEqual([
      "height must be a number above 0 and at most 1 (got '2')",
    ]);
    expect(messages(validateChart({ type: "bar", ymax: "x" }, BAR, EN))).toEqual([
      "ymax must be a number (got 'x')",
    ]);
    expect(
      validateChart({ type: "bar", height: "0,5", width: "0.8", ymin: "-1" }, BAR, DE),
    ).toEqual([]);
  });

  it("warns when show-data has more than 25 rows", () => {
    const many = src(
      ["A", "V"],
      Array.from({ length: 26 }, (_, i) => [`r${i}`, `${i}`]),
    );
    expect(validateChart({ type: "bar", "show-data": "true" }, many, EN)).toEqual([
      {
        severity: "warning",
        message: "show-data table has 26 rows; inside a figure it cannot break across pages",
        line: 3,
      },
    ]);
  });
});
