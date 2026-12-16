# Charts — design

Date: 2026-12-16
Status: approach agreed; builder check done

## Intent

Audit reports regularly contain bar, line and pie charts: findings per severity,
trends over time, shares of a total. Today an author builds them in another tool,
exports an image and embeds it. The image's numbers then live outside the document,
the fonts and colours do not match, and a reviewer cannot check the values.
druckform should draw these charts itself from data written in the document (or in
a CSV file next to it), typeset in the document's font and coloured from its style.

## Goals

- One container directive, `:::chart{type=…}`, whose body is a normal Markdown
  table. Outside druckform (Obsidian, GitHub, an editor) the chart reads as that
  table.
- The same rows can come from CSV instead: an external file
  (`::chart{type=… src="data.csv"}`) or a ` ```csv ` code block inside the chart.
- Chart types, all in scope for this design:
  - `bar`: grouped, stacked, horizontal
  - `line`: one or more series
  - `pie`, with a donut variant
  - `scatter`, with optional point labels
  - `radar`: e.g. maturity per area, current vs target
  - `risk-matrix`: likelihood × impact grid with items placed in their cells
  - `waterfall`: how a figure gets from a start value to an end value
- A chart with a `caption` is a numbered figure: it is in the list of figures and
  `:ref[<id>]` points to it, exactly like `:::figure`.
- Fonts come from the document; series colours come from the style.
- Numbers in the data and on axes and labels use one decimal separator per
  document: frontmatter `numberformat`, defaulting to the document language
  (`lang: de` → decimal comma).
- Every word a chart generates or recognises follows the document language: axis
  titles and the key of the risk matrix, the waterfall's `total` keyword, the
  default names of the likelihood/impact/ID columns (see "Language").
- Lint reports bad chart data with file and line: a non-numeric cell, a missing
  column, a pie with more than one value column, an unreadable CSV.
- Optionally the data table is printed under the chart (`show-data`), so a reader
  of the PDF can check the values.

## Non-goals

- Interactive charts or HTML output.
- Data from spreadsheets (`.xlsx`), databases or URLs. CSV only.
- Formulas or computed columns in the data. The author supplies the numbers.
- Charts generated automatically from other components (e.g. a risk matrix built
  from `:::finding` blocks). A possible later feature; nothing here may rule it out.
- Replacing Mermaid. Mermaid stays for flow diagrams, Gantt and timelines.
- A YAML chart spec in a code block (considered, rejected: see Approaches).
- Every pgfplots option exposed as an attribute. The attributes below are the
  contract; a template that needs more overrides the `chart` component.

## Anti-goals

- A chart that silently draws something other than the data: a misread number,
  a dropped row or a swapped column must be a lint error, never a quiet guess.
- A document that renders differently in the Docker image and locally because a
  LaTeX package is missing from the prewarmed bundle.

## Constraints

- Charts are drawn by LaTeX (pgfplots/TikZ), compiled by Tectonic like everything
  else. No browser, no new external binary.
- Every LaTeX package the charts use must be in Tectonic's bundle and must be
  added to `docker/tectonic-prewarm.tex`, so the image renders charts offline.
- `chart` is a normal base component (overridable and refinable in child templates
  like `figure`), not engine-managed like `include`. What the engine adds is the
  parsed data, handed to the component (see "Data path").
- Existing styles must keep working: chart colour tokens are optional. A style
  missing them is not a lint error (see "Colours").
- CSV files resolve relative to the file containing the directive, like images,
  and fall under the same Docker-relay mount rules as images.
- Visibility attributes (`audience`, `draft`) work on `chart` like on every
  directive; no chart-specific code needed.
- Do not include client context or the origin of this request in repo notes,
  commits or docs.

## Approaches

1. **`:::chart` around a Markdown table, optional `src=` CSV (chosen).** Reads as a
   table outside druckform, uses the same directive and attribute syntax as
   `:::figure`, and lint can check the data. CSV covers long series exported from
   tools.
2. **YAML spec in a ` ```chart ` code block.** Most flexible, but it reads as code
   to anyone outside druckform, and needs its own schema and docs. Anything it
   could say can be an attribute on `:::chart`.
3. **Mermaid charts (`pie`, `xychart-beta`).** Already work today through the
   diagram pipeline, but fonts do not match the document, colours only come via
   the Mermaid theme, no stacking, no number formatting, and they need a browser.

Rendering: pgfplots (chosen) over Mermaid or a JS charting library rendered to SVG,
for font and colour consistency and no browser in the pipeline.

## Markdown syntax

### Table body

```markdown
:::chart{type=bar stacked caption="Findings by severity" id=sev}
| Area     | High | Medium | Low |
|----------|------|--------|-----|
| Network  | 3    | 5      | 2   |
| Identity | 1    | 4      | 6   |
:::
```

- The body must contain exactly one Markdown table and nothing else (blank lines
  allowed). Other content is a lint error.
- The header row names the columns. Header cells are plain text (inline Markdown is
  rendered for legend and axis labels; it is not interpreted as data).

### CSV source

```markdown
::chart{type=line src="data/tickets.csv" x=Month caption="Open tickets per month"}
```

- Leaf form with `src` and no body. A container with both `src` and a body is a
  lint error.

### CSV in the block

````markdown
:::chart{type=line x=Month caption="Open tickets per month"}
```csv
Month;Open;Closed
Jan;12;9
Feb;15;11
```
:::
````

- The body is either exactly one Markdown table or exactly one fenced code block
  with the info string `csv` (user decision). The fence language says what the
  data is, so nothing is guessed. Any other body is a lint error naming both forms.
- Fenced code is already kept as written by the parser (no HTML-comment stripping,
  no directive parsing inside), so no parser change is needed. Blank lines in the
  CSV are ignored. Outside druckform the block reads as a CSV code block.

### CSV rules (file and block)

- First line is the header. Delimiter `,` or `;`, detected from the header line
  (German Excel exports use `;`). With `,` as delimiter and a decimal-comma
  `numberformat`, decimal values must be double-quoted (`"1,5"`); lint explains
  this when a row has too many fields. Double-quoted fields per RFC 4180. UTF-8,
  a BOM is ignored.

### Common attributes

| Attribute | Default | Meaning |
|---|---|---|
| `type` | required | `bar`, `line`, `pie`, `scatter`, `radar`, `risk-matrix`, `waterfall` |
| `caption` | none | Makes the chart a numbered, floating figure (`[htbp]`, like `:::figure`; list of figures). Without it, the chart is placed where it is written, unnumbered |
| `id` | none | Anchor for `:ref[id]`; same `fig:` namespace as `:::figure` |
| `src` | none | CSV file instead of a body |
| `x` | first column | Column with the categories (bar, line, pie, radar, waterfall) or x values (scatter) |
| `y` | all other columns | Comma-separated value columns to plot, in this order |
| `title` | none | Title drawn above the plot area (rarely needed when there is a caption) |
| `xlabel`, `ylabel` | none | Axis titles |
| `unit` | none | Suffix on value labels and the value axis, e.g. `%`, `€`, ` h` |
| `ymin`, `ymax` | from data | Value axis range |
| `legend` | `auto` | `auto` (shown when there is more than one series, or for pie), `none`, `right`, `below` |
| `height` | `0.35` | Plot height as a fraction of `\textheight` |
| `width` | `1` | Plot width as a fraction of `\linewidth` |
| `show-data` | `false` | Also print the data as a table under the chart |
| `colors` | style palette | Comma-separated colour token names overriding the series colours |

### Per-type behaviour and attributes

**bar**: one group per row, one bar per value column. `stacked` stacks the series;
`horizontal` swaps axes (good for long category names); `values` prints the value
on/above each bar.

**line**: x column is categories (in table order) unless every x cell is a number,
then it is a numeric axis. Empty cells are gaps in the line. `markers` (default
true) draws point markers; `values` labels points.

**pie**: exactly one value column (or `y=` naming one). `donut` draws a ring.
Labels show the percentage while the legend names the categories, and category
and percentage with `legend=none` (changed during implementation, so names are not
printed twice); `values` shows the raw value instead. Negative values are a lint error. Slices in table order, clockwise from
12 o'clock.

**scatter**: `x` is the x column, `y` one or more y columns (one marker style per
series). `label=<column>` prints that column's text next to each point. Both axes
numeric.

**radar**: one spoke per row (the x column names the spokes), one polygon per value
column (e.g. `Current`, `Target`). `max` sets the outer ring (default: largest value
rounded up). At least 3 rows.

**risk-matrix**: rows are items, not grid cells. Columns: an item name column
(`x`, default first), `likelihood` and `impact` columns (names set with
`likelihood=` and `impact=`, defaults `Likelihood` and `Impact`), and an optional
short-ID column (`id-column=`, default `ID` when present). Values are integers
1..`levels` (default 5).

- Orientation: impact on the horizontal axis, likelihood on the vertical axis,
  both increasing toward the top right (default, `x-axis=impact`).
  `x-axis=likelihood` swaps the two axes (titles and level labels swap with them).
- The grid is coloured by score (likelihood × impact), interpolated linearly from
  the low to the high colour.
- With an ID column, the cells show the IDs (several IDs in one cell are listed,
  comma-separated) and a key under the matrix lists `ID — name` in table order.
  Without one, the cells show the full names (fine for a few short names).
- Axis level names via `likelihood-labels` and `impact-labels` (comma-separated,
  `levels` entries, optional; default the numbers).

```markdown
:::chart{type=risk-matrix caption="Risk overview"}
| ID | Risk                  | Likelihood | Impact |
|----|-----------------------|------------|--------|
| R1 | Unpatched VPN         | 4          | 5      |
| R2 | Shared admin accounts | 3          | 4      |
:::
```

Here `x` defaults to the first column that is not the ID, likelihood or impact
column (`Risk`).

**waterfall**: one value column. The first row is the start value, drawn as a
total-style bar from 0. Every later row is a delta (positive and negative deltas get
different colours), except a row whose value cell is `total` (case-insensitive, the
keyword per language, see "Language"): it draws the running total up to that row
as a total-style bar. A `total` in the first row is a lint error (nothing to total yet).

```markdown
:::chart{type=waterfall unit=" h" caption="Effort from estimate to actual"}
| Step              | Hours |
|-------------------|-------|
| Estimate          | 120   |
| Scope additions   | 35    |
| Reuse             | -20   |
| Actual            | total |
:::
```

## Numbers

- A data cell is: optional sign (`+`, `-` or the Unicode minus `−`), digits, at
  most one decimal separator with digits after it, optional trailing `%` (ignored
  for the value; use `unit=%` for display), surrounding whitespace allowed.
  Exponents (`1e3`), currency symbols and spaces inside the number are errors.
- The decimal separator is set per document by the frontmatter key
  `numberformat`: `comma` or `point`. Without it, the document language decides:
  `comma` for `de`, `fr`, `es`, `it`, `nl`; `point` for `en` and when `lang` is
  not set. The other separator is never a decimal point. `numberformat` governs
  both reading the data and printing numbers (axes, value labels, percentages).
- A chart's own `numberformat=comma|point` attribute changes only how that chart's
  data is read; printing keeps the document's format. For data exported with the
  other separator (a point-decimal CSV in a German document) without editing it or
  changing every chart's axes (user decision after the first implementation).
- `numberformat` becomes a reserved frontmatter key, checked in every template:
  a value other than `comma` or `point` is an error in lint and stops render.
- Thousands separators are not accepted, and the wrong separator is never guessed
  at: in a decimal-comma document `1.000` is an error ("write 1000 or 1,0"), in a
  decimal-point document `1,000` is. Lint names the file, line and cell. This keeps
  `0.125` (English) and `0,125` (German) valid while no ambiguous cell is misread.
- The parser is one exported function (`parseChartNumber(text, numberformat)`), separate
  from the table code's existing `isNumericCell`, which keeps its current meaning
  (alignment only).
- An empty cell is a missing value: a gap in a line, no bar, no point. Pie,
  radar, risk-matrix and waterfall do not accept empty value cells.
- Output numbers use the document language: decimal comma for `de` (and other
  comma languages pgf knows), point otherwise.

## Colours

- Series colours come from optional colour tokens `chart1` … `chart8` in the style.
  Missing tokens fall back to a built-in palette (colour-blind safe, prints
  distinguishable in greyscale); if the style has `accent`, it is the first series
  colour of the fallback. A missing `chartN` token is never a lint error.
- `colors=` on a chart overrides the series order with named colour tokens; an
  unknown token name there is a lint error (as `ctx.color` already does).
- risk-matrix uses tokens `riskLow`, `riskMid` and `riskHigh` (fallback light
  green/amber/red) and interpolates low→mid→high (a straight green→red mix turns
  muddy brown in the middle cells; changed during implementation); waterfall uses `chartUp`/`chartDown`/`chartTotal`
  (fallback from the palette, total in a neutral grey).

## Language

Charts generate and recognise words; all of them follow `lang` (supported codes as
for the document: en, de, fr, es, it, nl; English when `lang` is unset), the same
way `changelog` picks its headings.

- Generated text, each overridable by an attribute: risk-matrix axis titles
  (`likelihood-title`, `impact-title`; e.g. de "Eintrittswahrscheinlichkeit",
  "Auswirkung") and the title of its key (`key-title`; e.g. de "Legende").
  Charts have no other generated words: category, series and legend text comes
  from the data.
- Recognised words: the waterfall total keyword and the default risk-matrix
  column names. English always works; the document language adds its own word,
  e.g. for `de`: `total` or `Summe`; columns `Likelihood`/`Eintrittswahrscheinlichkeit`
  /`Wahrscheinlichkeit`, `Impact`/`Auswirkung`, `ID`. Matching ignores case and
  surrounding whitespace. Attributes (`likelihood=`, `impact=`, `id-column=`) name
  any other column.
- The word lists for all six languages live in one table in the chart code, next to
  the generated defaults; the exact words are listed there and in the docs.

## Data path (how the component gets the data)

- The engine parses the chart's data before rendering: the body table's raw cell
  text (before inline rendering) or the CSV file. It hands the component a typed
  4th render argument, the same way built-in block components get `BlockElement`:
  `{ kind: "chart-data", columns: string[], rows: string[][], headerLatex: string[],
  cellLatex: string[][], source: { file, line } }`. `rows` holds the raw strings
  (for numbers); `cellLatex` the typeset text of every cell, used for categories,
  spokes, risk items and point labels. From a table body both `headerLatex` and
  `cellLatex` are rendered inline Markdown; from a CSV they are escaped plain text
  (CSV is not Markdown).
- Which directives get it: the component named `chart` and every alias whose
  `extends` chain reaches `chart` (the same resolution `isTodoDirective` uses for
  todo aliases). That includes a child template's full override of `chart`.
  A declarative (`.component.yaml`) `chart` cannot receive a payload: `druck doctor`
  and lint report it as an error.
- Validation (body is one table or `src`, columns exist, numbers parse, per-type
  rules) lives in one function used by both `druck lint` and `druck render`; render
  stops on errors like it does for nested landscape. It reads the resolved
  parameters (defaults applied) through base's attribute names, so an override of
  `chart` keeps base's attribute contract for those names and may add its own.
- This adds a public payload type and changes the render contract for one more
  component: bump `COMPONENT_CONTRACT_VERSION` as the SDK rules require.
- The `chart` component in `base` turns payload + params into pgfplots/TikZ.
  A template can override `chart` (own look) or refine its defaults
  (`chart: { extends: base.chart, defaults: { legend: below } }`).

## Interaction with existing features

- Inside `:::landscape` a chart uses the landscape `\linewidth`.
- Inside `:::figure` a chart without its own caption is the figure's content; a
  chart with its own caption inside a figure is a lint error (two captions).
- `list-of-figures` lists captioned charts.
- `show-data` prints the data as an uncaptioned table (no number, not in the list
  of tables) directly under the plot, inside the same figure float when the chart
  has a caption, so chart and numbers never drift apart. It uses `block:table`'s
  output, so table styling applies; inside a float the table cannot break across
  pages, so lint warns when `show-data` is set on more than 25 rows.
- In the `client` profile, hidden rows are not supported (no per-row visibility);
  `audience` hides the whole chart.

## Documentation

- `docs/authoring.md`: a "Charts" section with one example per type and the
  attribute table.
- Both skills (`druckform`, `druckform-authoring`): the syntax summary and the
  payload for template authors overriding `chart`.
- `docs/extending-druckform.md`: the `chart-data` payload and number parser.
- Example document in `templates/examples` rendering every chart type.

## Decisions (marked "user decision", the rest are mine for review)

- Thousands separators rejected rather than guessed.
- Chart colour tokens optional with a fallback palette, so no existing style breaks.
- `chart` is a base component with an engine-supplied payload, not engine-managed.
- Default height 0.35 of the text height; legend shown only when useful.
- Numbers (user decision): frontmatter `numberformat` (`comma`/`point`), default
  from `lang`; the other separator is an error, never a thousands separator. A
  per-chart `numberformat` attribute for reading only (added later).
- CSV in the block (user decision) as a ` ```csv ` code block in the chart body.
- Language (user decision): generated and recognised words follow `lang`;
  English always recognised; attributes override generated words.
- Payload and validation keyed on `chart` and its alias chain; declarative `chart`
  overrides are an error.
- Captioned charts float like `:::figure`; `show-data` sits inside the float,
  uncaptioned, with a lint warning above 25 rows.
- Labels from a table body are inline Markdown; from a CSV they are plain text.
- Risk matrix (user decision): impact horizontal, likelihood vertical by default,
  `x-axis=likelihood` to swap; short IDs in the cells with a key below.
- Waterfall: first row is the start bar, `total` (any case) marks running totals,
  own `chartTotal` colour.

## Left to the builder

- Exact pgfplots/TikZ packages and libraries per type (e.g. `pgf-pie` or plain
  TikZ for pie, `polar` library for radar), within the bundle/prewarm constraint.
- The fallback palette's exact colours (must meet the colour-blind/greyscale goal).
- Label collision handling in scatter and risk-matrix cells beyond listing.
- Where the CSV and number parsers live in `src/`.
