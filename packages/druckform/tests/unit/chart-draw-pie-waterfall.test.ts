import { describe, expect, it } from "vitest";
import { renderChart } from "../../src/chart/render.js";
import { data, fakeCtx } from "./chart-draw-helpers.js";

const PIE = [
  ["High", "50"],
  ["Medium", "37,5"],
  ["Low", "12,5"],
];
const pie = (params: Record<string, string>, ctx = fakeCtx()) =>
  renderChart(params, data(params, ["Severity", "Count"], PIE, "comma"), ctx);

/** Angles of every arc[start angle=…, end angle=…] in order. */
function arcs(tex: string): Array<[number, number]> {
  return [...tex.matchAll(/arc\[start angle=(-?[\d.]+), end angle=(-?[\d.]+), radius=1\]/g)].map(
    (m) => [Number(m[1]), Number(m[2])],
  );
}

describe("pie", () => {
  it("draws one wedge per row, clockwise from 12 o'clock, covering the circle", () => {
    const tex = pie({ type: "pie" });
    expect(arcs(tex)).toEqual([
      [90, -90],
      [-90, -225],
      [-225, -270],
    ]);
    expect(tex).toContain("\\fill[druckChartFallback1] (0,0) -- (90:1)");
  });

  it("labels wedges with percentages in the number format; legend names the categories", () => {
    const tex = pie({ type: "pie" });
    expect(tex).toContain("\\pgfkeys{/pgf/number format/.cd,use comma,1000 sep={}}");
    expect(tex).toContain("{\\pgfmathprintnumber{50}\\,\\%}");
    expect(tex).toContain("{\\pgfmathprintnumber{12.5}\\,\\%}");
    expect(tex).toContain("{High}");
    expect(tex).toContain("{Low}");
  });

  it("puts the category into the label when there is no legend", () => {
    expect(pie({ type: "pie", legend: "none" })).toContain(
      "{High: \\pgfmathprintnumber{50}\\,\\%}",
    );
  });

  it("shows raw values with the unit when asked", () => {
    expect(pie({ type: "pie", values: "true", unit: "h" })).toContain(
      "{\\pgfmathprintnumber{37.5}\\,h}",
    );
  });

  it("draws a donut as rings", () => {
    const tex = pie({ type: "pie", donut: "true" });
    expect(tex).toContain("arc[start angle=-90, end angle=90, radius=0.55]");
    expect(tex).not.toContain("(0,0) --");
  });

  it("sizes the circle from height", () => {
    expect(pie({ type: "pie", height: "0.5" })).toContain(
      "\\begin{tikzpicture}[x=0.25\\textheight,y=0.25\\textheight]",
    );
  });
});

describe("waterfall", () => {
  const ROWS = [
    ["Estimate", "120"],
    ["Scope", "35"],
    ["Reuse", "-20"],
    ["Actual", "total"],
  ];
  const fall = (params: Record<string, string>, rows = ROWS, lang?: string, ctx = fakeCtx()) =>
    renderChart(params, data(params, ["Step", "Hours"], rows, "point", lang), ctx);

  it("stacks an invisible base under up, down and total bars", () => {
    const tex = fall({ type: "waterfall" });
    expect(tex).toContain("ybar stacked");
    expect(tex).toContain(
      "draw=none,fill=none,forget plot] coordinates {(1,0) (2,120) (3,135) (4,0)}",
    );
    expect(tex).toContain("coordinates {(1,0) (2,35) (3,0) (4,0)}"); // up
    expect(tex).toContain("coordinates {(1,0) (2,0) (3,20) (4,0)}"); // down
    expect(tex).toContain("coordinates {(1,120) (2,0) (3,0) (4,135)}"); // totals
    expect(tex).toContain("xticklabels={{Estimate},{Scope},{Reuse},{Actual}}");
  });

  it("colours up, down and total bars from tokens or the fallback", () => {
    const fallback = fall({ type: "waterfall" });
    expect(fallback).toContain("fill=druckChartFallback3");
    expect(fallback).toContain("fill=druckChartFallback6");
    expect(fallback).toContain("fill=black!45");
    const tokens = fall(
      { type: "waterfall" },
      ROWS,
      undefined,
      fakeCtx(["chartUp", "chartDown", "chartTotal"]),
    );
    expect(tokens).toContain("fill=druckChartUp");
    expect(tokens).toContain("fill=druckChartDown");
    expect(tokens).toContain("fill=druckChartTotal");
  });

  it("recognises the total keyword of the document language", () => {
    const rows = [
      ["Start", "10"],
      ["Plus", "5"],
      ["Ende", "Summe"],
    ];
    expect(fall({ type: "waterfall" }, rows, "de")).toContain("coordinates {(1,10) (2,0) (3,15)}");
  });
});

describe("waterfall below zero", () => {
  it("stacks negative values on the previous series, so the base still lifts the bar", () => {
    const p = { type: "waterfall" };
    const rows = [
      ["Start", "10"],
      ["Cut", "-30"],
      ["Back", "20"],
      ["End", "total"],
    ];
    const tex = renderChart(p, data(p, ["Step", "V"], rows), fakeCtx());
    expect(tex).toContain("stack negative=on previous");
    expect(tex).toContain("coordinates {(1,0) (2,-20) (3,-20) (4,0)}"); // base
    expect(tex).not.toContain("ymin=0");
  });
});

describe("waterfall labels and width", () => {
  it("wraps long step names and fits the line", () => {
    const p = { type: "waterfall" };
    const rows = [
      ["Start", "10"],
      ["A long step name", "5"],
      ["More", "-2"],
      ["End", "total"],
    ];
    const tex = renderChart(p, data(p, ["Step", "V"], rows), fakeCtx());
    expect(tex).toContain("xticklabel style={align=center,text width=0.2\\linewidth}");
    expect(tex).toContain("\\begin{adjustbox}{max width=\\linewidth}");
  });
});
