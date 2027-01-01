---
title: Charts
description: Turn a table or a CSV file into a bar, line, pie, scatter, radar, waterfall or risk chart.
---

You can turn a table into a chart that uses the fonts and colours of your document. The numbers stay in the Markdown file, where you can edit them.

```markdown
# Sales

Figure :ref[sales] shows the first three months.

:::chart{type=bar caption="Cups and slices sold" id=sales}
| Month    | Coffee | Cake |
|----------|--------|------|
| January  | 420    | 180  |
| February | 460    | 210  |
| March    | 530    | 260  |
:::
```

The first column names the groups. Every other column is a series with its own colour. `type` is required, everything else is optional.

With a `caption` the chart becomes a numbered [figure](figures.md): it moves to the nearest place where it fits, and `:ref[sales]` prints its number. Without one it stays where you write it. Between two paragraphs, a chart with a caption needs [a paragraph break](figures.md#figures-between-two-paragraphs).

## Where the data comes from

The data is one of these:

- a Markdown table between `:::chart` and `:::`
- a `csv` code block in the same place
- a CSV file named with `src`

````markdown
# Visitors

:::chart{type=line}
```csv
Month;Guests
January;610
February;655
March;740
```
:::

::chart{type=line src="data/visitors.csv" caption="Visitors per month"}
````

The path starts at the folder of the Markdown file. Note the two colons: a chart with `src` is a single line without `:::` at the end.

The first line of the CSV names the columns. Separate the values with commas or semicolons. Put a value in double quotation marks if it contains the separator, for example `"Tea, hot"`.

## How to write numbers

Write `1000` without a separator for thousands. Decimals have a point in English documents, and a comma when `lang` in the frontmatter is `de`, `fr`, `es`, `it` or `nl`. A `%` sign after a number is allowed.

If a file uses the other sign, set `numberformat=point` or `numberformat=comma` on the chart. The PDF still prints the numbers in the style of the document's language. To change that, [set `numberformat` in the frontmatter](language-and-metadata.md#language).

From 10000 on, an axis prints small numbers and a factor such as 10⁴. To avoid this, give the data in thousands and say so in `ylabel`.

## Chart types

### Bar

`type=bar` draws the bars next to each other, as in the first example.

| Option | Effect |
|---|---|
| `stacked` | Puts the series on top of each other |
| `horizontal` | Draws the bars from left to right, good for long names |
| `values` | Prints the number at each bar |

```markdown
:::chart{type=bar horizontal values unit="%" caption="What guests order"}
| Order               | Share |
|---------------------|-------|
| Coffee to go        | 48    |
| Coffee and cake     | 31    |
| Breakfast for two   | 21    |
:::
```

### Line

`type=line` connects the points of each series. An empty cell leaves a gap.

| Option | Effect |
|---|---|
| `values` | Prints the number at each point |
| `markers=false` | Hides the points |

```markdown
:::chart{type=line ylabel="Guests" ymin=0 caption="Guests per month"}
| Month    | This year | Last year |
|----------|-----------|-----------|
| January  | 610       | 540       |
| February | 655       | 560       |
| March    | 740       | 590       |
:::
```

### Pie

`type=pie` shows the share of each row. It needs exactly one column of numbers, or `y` to pick one.

| Option | Effect |
|---|---|
| `donut` | Draws a ring |
| `values` | Prints the values instead of percentages |
| `legend=none` | Prints the names at the slices instead of a legend |

```markdown
:::chart{type=pie donut legend=none caption="Sales by product"}
| Product | Euros |
|---------|-------|
| Coffee  | 5300  |
| Cake    | 2600  |
| Lunch   | 3400  |
:::
```

### Scatter

`type=scatter` places each row by two numbers. `x` and `y` name their columns, and `label` names the column with the text for each point.

```markdown
:::chart{type=scatter x=Rent y=Guests label=Place xlabel="Rent in euros" ylabel="Guests per day" caption="Places we looked at"}
| Place         | Rent | Guests |
|---------------|------|--------|
| Market square | 1800 | 320    |
| Station       | 1500 | 410    |
| Harbour       | 900  | 150    |
:::
```

### Radar

`type=radar` compares several qualities at once. It needs at least three rows. `max` sets the value of the outer ring.

```markdown
:::chart{type=radar max=5 caption="How guests rate us"}
| Quality | Today | Goal |
|---------|-------|------|
| Service | 3     | 5    |
| Menu    | 4     | 4    |
| Space   | 2     | 4    |
| Price   | 5     | 4    |
:::
```

### Waterfall

`type=waterfall` shows how a number changes step by step. The first row is the start. Each further row is added or subtracted. The word `total` instead of a number draws the sum so far.

```markdown
:::chart{type=waterfall unit="€" caption="From budget to plan"}
| Step         | Euros |
|--------------|-------|
| Budget       | 6000  |
| Oven         | 2400  |
| Used chairs  | -1500 |
| Plan         | total |
:::
```

The chart prints no numbers at the bars. Add `show-data` to print the table below it.

### Risk matrix

`type=risk-matrix` places risks by likelihood and impact, both from 1 to 5.

```markdown
:::chart{type=risk-matrix caption="Risks before the opening"}
| ID | Risk                 | Likelihood | Impact |
|----|----------------------|------------|--------|
| R1 | Opening is delayed   | 3          | 4      |
| R2 | Oven breaks down     | 2          | 5      |
| R3 | Milk delivery late   | 4          | 2      |
:::
```

The matrix shows the IDs, and a key below it lists the names. Without an `ID` column the names stand in the matrix.

| Option | Effect |
|---|---|
| `levels` | Number of levels, from 2 to 10 |
| `likelihood-labels`, `impact-labels` | Names for the levels, separated by commas, one for each level |
| `likelihood-title`, `impact-title`, `key-title` | Other titles for the axes and the key |
| `x-axis=likelihood` | Swaps the axes |
| `likelihood`, `impact`, `id-column` | The names of your columns, if they differ from the example |

## Options for all charts

| Option | Default | Effect |
|---|---|---|
| `caption` | none | Text below the chart, with a figure number. Markdown in it prints as typed. |
| `id` | none | Name for `:ref[...]`, needs a `caption` |
| `x` | first column | Column with the groups |
| `y` | all other columns | Columns to draw, separated by commas |
| `title` | none | Title above the chart, except for risk matrices |
| `xlabel`, `ylabel` | none | Titles of the axes, for bar, line, scatter and waterfall charts |
| `unit` | none | Unit after the values, such as `%` |
| `ymin`, `ymax` | from the data | Range of the value axis, for bar, line, scatter and waterfall charts |
| `legend` | `auto` | `none`, `right` or `below`. `auto` shows a legend for pie charts and for two or more series. Waterfall charts and risk matrices have none. |
| `height` | `0.35` | Height of the chart as a share of the text height |
| `width` | `1` | Width as a share of the text width, for bar, line, scatter and waterfall charts |
| `numberformat` | from the language | How the numbers in the data are written: `point` or `comma` |
| `show-data` | off | Prints the data as a table below the chart |
| `colors` | from the style | Colours for bar, line, pie, scatter and radar charts, by their names in the [style](../reference/style.md#colours): `colors="danger,accent"` |

Put a value in quotation marks if it contains a space. `accent`, `warning` and `danger` are colours that every style has.

## If a chart runs off the page

druckform doesn't shrink pie charts, radar charts and risk matrices to fit the page. Look at them in the PDF.

- They get wider as well as higher with `height`. If one is too large, set a smaller `height`.
- Long names beside a pie can run over the edge. Put the legend below it with `legend=below`.
- A risk matrix with many risks has a long key. Split the risks into two charts.
