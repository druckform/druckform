---
"@druckform/core": minor
---

Charts: `:::chart{type=...}` draws bar (grouped, stacked, horizontal), line, pie and
donut, scatter, radar, waterfall and risk-matrix charts with LaTeX (pgfplots), so they
use the document's font and the style's colours. The data is a Markdown table in the
block, a ```` ```csv ```` code block in the block, or a CSV file named with
`src="data.csv"`. With a `caption` the chart is a numbered figure that `:ref` can point
to; `show-data` also prints the data as a table. Lint and render check the data first
and name the file, line and column of a value that is not a number.

New frontmatter `numberformat: comma|point` sets the decimal separator of chart data
and printed chart numbers; without it the document language decides (`comma` for
`de`, `fr`, `es`, `it`, `nl`). A chart's own `numberformat` attribute changes only
how that chart's data is read, for data exported with the other separator. Words the charts write or recognise (risk-matrix axis
titles and key, the waterfall `total` row) follow the document language.

Series colours come from the optional style tokens `chart1`…`chart8` (waterfall:
`chartUp`, `chartDown`, `chartTotal`; risk matrix: `riskLow`, `riskMid`, `riskHigh`),
with a colour-blind-safe built-in palette as fallback.

**Breaking changes**

- **Component contract version 2.** The 4th `render` argument of `chart`, its aliases
  and template overrides of `chart` is a `ChartData` payload. A template that already
  defines a component named `chart` must make it a TypeScript component with
  `meta.chartData: true`, or rename it; a declarative `chart` is a lint and render
  error.
- **`numberformat` is a reserved frontmatter key.** A document that used it for its
  own purposes gets an error unless the value is `comma` or `point`.
