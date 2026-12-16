import { describe, expect, it } from "vitest";
import { renderChart } from "../../src/chart/render.js";
import { data, fakeCtx } from "./chart-draw-helpers.js";

describe("radar", () => {
  const COLS = ["Area", "Current", "Target"];
  const ROWS = [
    ["Gov", "2", "4"],
    ["Ops", "3", "4"],
    ["Net", "1,5", "3"],
    ["Id", "2", "5"],
    ["Data", "4", "4"],
  ];
  const radar = (params: Record<string, string>) =>
    renderChart(params, data(params, COLS, ROWS, "comma"), fakeCtx());

  it("puts one spoke per row and closes each series", () => {
    const tex = radar({ type: "radar" });
    expect(tex).toContain("\\begin{polaraxis}[");
    expect(tex).toContain("xtick={0,72,144,216,288}");
    expect(tex).toContain("xticklabels={{Gov},{Ops},{Net},{Id},{Data}}");
    expect(tex).toContain("coordinates {(0,2) (72,3) (144,1.5) (216,2) (288,4) (360,2)}");
    expect(tex.match(/\\addplot\+/g)).toHaveLength(2);
    expect(tex).toContain("\\addlegendentry{Current}");
  });

  it("sets the outer ring from max or the largest value rounded up", () => {
    expect(radar({ type: "radar" })).toContain("ymax=5");
    expect(radar({ type: "radar", max: "10" })).toContain("ymax=10");
    expect(radar({ type: "radar" })).toContain("ymin=0");
  });
});

describe("risk matrix", () => {
  const COLS = ["ID", "Risk", "Likelihood", "Impact"];
  const ROWS = [
    ["R1", "Unpatched VPN", "4", "5"],
    ["R2", "Shared admins", "3", "4"],
    ["R3", "Old TLS", "4", "5"],
  ];
  const risk = (params: Record<string, string>, cols = COLS, rows = ROWS, lang?: string) =>
    renderChart(params, data(params, cols, rows, "point", lang), fakeCtx());

  it("places items by impact (x) and likelihood (y), several per cell", () => {
    const tex = risk({ type: "risk-matrix" });
    expect(tex).toContain("at (4.5,3.5) {R1, R3};");
    expect(tex).toContain("at (3.5,2.5) {R2};");
  });

  it("swaps the axes with x-axis=likelihood", () => {
    const tex = risk({ type: "risk-matrix", "x-axis": "likelihood" });
    expect(tex).toContain("at (3.5,4.5) {R1, R3};");
  });

  it("colours cells by score from low through mid to high", () => {
    const tex = risk({ type: "risk-matrix" });
    expect(tex).toContain(
      "\\fill[druckRiskMidFallback!0!druckRiskLowFallback] (0,0) rectangle (1,1);",
    );
    expect(tex).toContain(
      "\\fill[druckRiskMidFallback!67!druckRiskLowFallback] (2,2) rectangle (3,3);",
    );
    expect(tex).toContain(
      "\\fill[druckRiskHighFallback!100!druckRiskMidFallback] (4,4) rectangle (5,5);",
    );
  });

  it("uses riskLow, riskMid and riskHigh tokens when the style has them", () => {
    const p = { type: "risk-matrix" };
    const tex = renderChart(p, data(p, COLS, ROWS), fakeCtx(["riskLow", "riskMid", "riskHigh"]));
    expect(tex).toContain("\\fill[druckRiskMid!0!druckRiskLow] (0,0)");
    expect(tex).toContain("\\fill[druckRiskHigh!100!druckRiskMid] (4,4)");
  });

  it("draws one white line per cell border", () => {
    const tex = risk({ type: "risk-matrix" });
    expect(tex).not.toContain("grid (");
    expect(tex).toContain("\\draw[white,line width=1pt] (1,0) -- (1,5);");
    expect(tex).toContain("\\draw[white,line width=1pt] (0,4) -- (5,4);");
  });

  it("lists the key under the grid", () => {
    const tex = risk({ type: "risk-matrix" });
    expect(tex).toContain("\\textbf{Key}");
    expect(tex).toContain("R1 — Unpatched VPN");
    expect(tex.indexOf("R1 — Unpatched VPN")).toBeLessThan(tex.indexOf("R2 — Shared admins"));
  });

  it("uses the document language for titles and key, overridable", () => {
    const de = ["ID", "Risiko", "Eintrittswahrscheinlichkeit", "Auswirkung"];
    const tex = risk({ type: "risk-matrix" }, de, ROWS, "de");
    expect(tex).toContain("{Auswirkung}");
    expect(tex).toContain("{Eintrittswahrscheinlichkeit}");
    expect(tex).toContain("\\textbf{Legende}");
    expect(risk({ type: "risk-matrix", "likelihood-title": "P" }, de, ROWS, "de")).toContain("{P}");
  });

  it("writes level labels when given, else the numbers", () => {
    expect(risk({ type: "risk-matrix" })).toContain("at (0.5,0) {1};");
    const named = risk({ type: "risk-matrix", "impact-labels": "a,b,c,d,e" });
    expect(named).toContain("at (0.5,0) {a};");
  });

  it("shows full names in the cells without an ID column, and no key", () => {
    const tex = risk(
      { type: "risk-matrix" },
      ["Risk", "Likelihood", "Impact"],
      [["Unpatched VPN", "4", "5"]],
    );
    expect(tex).toContain("{Unpatched VPN};");
    expect(tex).not.toContain("\\textbf{Key}");
  });
});

describe("chart preamble", () => {
  it("loads adjustbox with the same options as the image component, so they never clash", async () => {
    const { CHART_PREAMBLE } = await import("../../src/chart/draw/palette.js");
    expect(CHART_PREAMBLE).toContain("\\usepackage[export]{adjustbox}");
  });
});
