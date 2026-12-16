import { CHART_PREAMBLE, type Component, renderChart, z } from "@druckform/core";

const opt = z.string().optional();

// Every attribute from the charts spec; values stay strings (the engine validates them).
export const schema = z.object({
  type: z.string(),
  caption: opt,
  id: opt,
  src: opt,
  x: opt,
  y: opt,
  title: opt,
  xlabel: opt,
  ylabel: opt,
  unit: opt,
  ymin: opt,
  ymax: opt,
  legend: opt,
  height: opt,
  width: opt,
  "show-data": opt,
  numberformat: opt,
  colors: opt,
  stacked: opt,
  horizontal: opt,
  values: opt,
  markers: opt,
  donut: opt,
  label: opt,
  max: opt,
  likelihood: opt,
  impact: opt,
  "id-column": opt,
  levels: opt,
  "x-axis": opt,
  "likelihood-labels": opt,
  "impact-labels": opt,
  "likelihood-title": opt,
  "impact-title": opt,
  "key-title": opt,
});

// pgfplots, its polar library and the fallback colours.
export const preamble = CHART_PREAMBLE;

export const meta = {
  name: "chart",
  description:
    'Bar, line, pie, scatter, radar, risk-matrix or waterfall chart from a Markdown table, a ```csv block or src="file.csv".',
  acceptsChildren: true,
  chartData: true,
  example:
    ':::chart{type=bar caption="Findings by severity" id=sev}\n| Area | High | Low |\n|------|------|-----|\n| Network | 3 | 2 |\n:::',
};

export const render: Component<typeof schema> = (params, _children, ctx, element) => {
  if (element?.kind !== "chart-data") {
    throw new Error("chart: missing chart data (the engine supplies it for chart directives)");
  }
  return renderChart(params, element, ctx);
};
