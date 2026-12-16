import { describe, expect, it } from "vitest";
import { renderChart } from "../../src/chart/render.js";
import { data, fakeCtx } from "./chart-draw-helpers.js";

const COLS = ["Area", "High", "Low"];
const ROWS = [
  ["Net", "3", "2"],
  ["Id", "1,5", "6"],
];
const draw = (
  params: Record<string, string>,
  ctx = fakeCtx(),
  rows = ROWS,
  fmt: "comma" | "point" = "comma",
) => renderChart(params, data(params, COLS, rows, fmt), ctx);

describe("bar", () => {
  it("draws one bar series per value column at numbered positions", () => {
    const tex = draw({ type: "bar" });
    expect(tex).toContain("\\begin{axis}[");
    expect(tex).toContain("ybar,");
    expect(tex).toContain("xtick={1,2}");
    expect(tex).toContain("xticklabels={{Net},{Id}}");
    expect(tex).toContain("coordinates {(1,3) (2,1.5)}");
    expect(tex).toContain("coordinates {(1,2) (2,6)}");
    expect(tex).toContain("\\addlegendentry{High}");
  });

  it("stacks, turns horizontal and prints values", () => {
    expect(draw({ type: "bar", stacked: "true" })).toContain("ybar stacked,");
    const h = draw({ type: "bar", horizontal: "true" });
    expect(h).toContain("xbar,");
    expect(h).toContain("ytick={1,2}");
    expect(h).toContain("yticklabels={{Net},{Id}}");
    expect(h).toContain("y dir=reverse");
    expect(h).toContain("coordinates {(3,1) (1.5,2)}");
    expect(draw({ type: "bar", values: "true" })).toContain("nodes near coords");
  });

  it("skips empty cells", () => {
    const tex = draw({ type: "bar" }, fakeCtx(), [
      ["Net", "", "2"],
      ["Id", "1", "6"],
    ]);
    expect(tex).toContain("coordinates {(2,1)}");
  });

  it("stacks an empty cell as 0, since stacked series need equal points", () => {
    const tex = draw({ type: "bar", stacked: "true" }, fakeCtx(), [
      ["Net", "", "2"],
      ["Id", "1", "6"],
    ]);
    expect(tex).toContain("coordinates {(1,0) (2,1)}");
  });
});

describe("line", () => {
  it("uses numbered positions for category x and breaks the line at gaps", () => {
    const tex = draw({ type: "line" }, fakeCtx(), [
      ["Jan", "1", "2"],
      ["Feb", "", "3"],
      ["Mar", "3", "4"],
    ]);
    expect(tex).toContain("xticklabels={{Jan},{Feb},{Mar}}");
    expect(tex).toContain("unbounded coords=jump");
    expect(tex).toContain("coordinates {(1,1) (2,nan) (3,3)}");
    expect(tex).not.toContain("only marks");
  });

  it("uses a numeric x axis when every x cell is a number", () => {
    const tex = renderChart(
      { type: "line" },
      data(
        { type: "line" },
        ["Year", "V"],
        [
          ["2024", "1"],
          ["2025", "2"],
        ],
      ),
      fakeCtx(),
    );
    expect(tex).not.toContain("xticklabels");
    expect(tex).toContain("coordinates {(2024,1) (2025,2)}");
  });

  it("turns markers off", () => {
    expect(draw({ type: "line", markers: "false" })).toContain("no markers");
  });
});

describe("scatter", () => {
  it("draws marks only, with point labels", () => {
    const p = { type: "scatter", x: "X", y: "Y", label: "Name" };
    const tex = renderChart(p, data(p, ["Name", "X", "Y"], [["A, [b]", "1", "2"]]), fakeCtx());
    expect(tex).toContain("only marks");
    expect(tex).toContain("point meta=explicit symbolic");
    expect(tex).toContain("(1,2) [{A, [b]}]");
  });
});

describe("shared axis options", () => {
  it("writes title, axis labels, size, range and unit", () => {
    const tex = draw({
      type: "bar",
      title: "T & U",
      xlabel: "Area",
      ylabel: "Count",
      width: "0.6",
      height: "0,5",
      ymin: "0",
      ymax: "10",
      unit: " %",
    });
    expect(tex).toContain("title={T \\& U}");
    expect(tex).toContain("xlabel={Area}");
    expect(tex).toContain("ylabel={Count}");
    expect(tex).toContain("width=0.6\\linewidth");
    expect(tex).toContain("height=0.5\\textheight");
    expect(tex).toContain("ymin=0");
    expect(tex).toContain("ymax=10");
    expect(tex).toContain("yticklabel={\\pgfmathprintnumber{\\tick}\\,\\%}");
  });

  it("defaults to the full width and 0.35 of the text height", () => {
    const tex = draw({ type: "bar" });
    expect(tex).toContain("width=1\\linewidth");
    expect(tex).toContain("height=0.35\\textheight");
  });

  it("prints numbers in the document's number format", () => {
    expect(draw({ type: "bar" }, fakeCtx(), ROWS, "comma")).toContain(
      "/pgf/number format/use comma",
    );
    expect(draw({ type: "bar" }, fakeCtx(), ROWS, "point")).not.toContain("use comma");
    expect(draw({ type: "bar" })).toContain("/pgf/number format/1000 sep={}");
  });

  it("shows the legend only when useful, and where asked", () => {
    const one = { type: "bar", y: "High" };
    expect(renderChart(one, data(one, COLS, ROWS), fakeCtx())).not.toContain("addlegendentry");
    expect(draw({ type: "bar", legend: "none" })).not.toContain("addlegendentry");
    expect(draw({ type: "bar", legend: "right" })).toContain("legend pos=outer north east");
    expect(draw({ type: "bar" })).toContain(
      "legend style={at={(xticklabel cs:0.5)},anchor=north,yshift=-0.6em,legend columns=-1}",
    );
  });
});

describe("colours", () => {
  it("uses chartN tokens, else accent then the fallback palette", () => {
    expect(draw({ type: "bar" }, fakeCtx(["chart1", "chart2"]))).toContain("fill=druckChart1");
    const accent = draw({ type: "bar" }, fakeCtx(["accent"]));
    expect(accent).toContain("fill=druckAccent");
    expect(accent).toContain("fill=druckChartFallback1");
    expect(draw({ type: "bar" })).toContain("fill=druckChartFallback1");
  });

  it("follows colors= in order", () => {
    const tex = draw({ type: "bar", colors: "warning, accent" }, fakeCtx(["accent", "warning"]));
    expect(tex.indexOf("fill=druckWarning")).toBeLessThan(tex.indexOf("fill=druckAccent"));
  });
});

describe("bar layout", () => {
  it("starts the value axis at 0 unless a value is negative or ymin is set", () => {
    expect(draw({ type: "bar" })).toContain("ymin=0");
    expect(draw({ type: "bar", horizontal: "true" })).toContain("xmin=0");
    const neg = draw({ type: "bar" }, fakeCtx(), [["Net", "-1", "2"]]);
    expect(neg).not.toContain("ymin=0");
    expect(draw({ type: "bar", ymin: "2" })).toContain("ymin=2");
    expect(draw({ type: "bar", ymin: "2" })).not.toContain("ymin=0");
  });

  it("sizes bars to the group and keeps groups close", () => {
    expect(draw({ type: "bar" })).toContain("bar width=0.35");
    expect(draw({ type: "bar", stacked: "true" })).toContain("bar width=0.6");
    expect(draw({ type: "bar" })).toContain("enlarge x limits={abs=0.6}");
  });

  it("prints value labels in black, small", () => {
    expect(draw({ type: "bar", values: "true" })).toContain(
      "every node near coord/.append style={font=\\footnotesize,text=black}",
    );
  });
});

describe("line x ticks", () => {
  it("puts ticks on the data when every x value is a whole number", () => {
    const p = { type: "line" };
    const years = renderChart(
      p,
      data(
        p,
        ["Year", "V"],
        [
          ["2024", "1"],
          ["2025", "2"],
        ],
      ),
      fakeCtx(),
    );
    expect(years).toContain("xtick=data");
    const frac = renderChart(
      p,
      data(
        p,
        ["X", "V"],
        [
          ["0.5", "1"],
          ["2", "2"],
        ],
      ),
      fakeCtx(),
    );
    expect(frac).not.toContain("xtick=data");
  });
});

describe("legend placement", () => {
  const p2 = (extra: Record<string, string>) => draw({ type: "bar", ...extra });

  it("narrows the plot when the legend sits on the right, so it stays inside the text width", () => {
    const tex = p2({ legend: "right" });
    expect(tex).toContain("width=0.78\\linewidth");
    expect(tex).toContain("legend pos=outer north east");
    expect(p2({ legend: "right", width: "0.5" })).toContain("width=0.39\\linewidth");
  });

  it("puts the legend below under the tick labels, and lower still under an x label", () => {
    expect(p2({})).toContain(
      "legend style={at={(xticklabel cs:0.5)},anchor=north,yshift=-0.6em,legend columns=-1}",
    );
    expect(p2({ xlabel: "Area" })).toContain("yshift=-2.4em");
  });
});

describe("data read with its own format", () => {
  it("reads cells with dataFormat and prints with numberFormat", () => {
    const p = { type: "bar" };
    const tex = renderChart(
      p,
      data(p, ["A", "V", "W"], [["a", "1.5", "2"]], "comma", "de", "point"),
      fakeCtx(),
    );
    expect(tex).toContain("(1,1.5)");
    expect(tex).toContain("/pgf/number format/use comma");
  });
});

describe("fitting the text width", () => {
  it("shrinks an axis chart that would be wider than the line (long tick labels)", () => {
    const tex = draw({ type: "bar", horizontal: "true" });
    expect(tex).toContain("\\begin{adjustbox}{max width=\\linewidth}\n\\begin{tikzpicture}");
    expect(tex).toContain("\\end{tikzpicture}\n\\end{adjustbox}");
  });

  it("wraps long category labels within one category step", () => {
    expect(draw({ type: "bar" })).toContain(
      "xticklabel style={align=center,text width=0.4\\linewidth}",
    );
    expect(draw({ type: "bar", horizontal: "true" })).not.toContain("text width");
  });
});
