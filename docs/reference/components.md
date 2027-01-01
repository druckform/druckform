---
title: Component reference
description: Every component with its options and an example to copy.
---

These components work with every template. [Callouts and other components](../write/components.md) is an introduction, and [Kits](../kits/use.md) add more.

| For | Components |
|---|---|
| Boxes | [`callout`](#callout), [`note`, `tip`, `warning`, `danger`, `infobox`](#note-tip-warning-danger-infobox), [`pullquote`](#pullquote) |
| Figures, charts and code | [`figure`](#figure), [`chart`](#chart), [`code`](#code) |
| References and lists | [`ref`](#ref), [`list-of-figures`](#list-of-figures), [`list-of-tables`](#list-of-tables), [`footnote`](#footnote) |
| Terms and key data | [`term`](#term), [`glossary`](#glossary), [`deflist`](#deflist), [`metadata`](#metadata), [`changelog`](#changelog), [`badge`](#badge) |
| Pages | [`pagebreak`](#pagebreak), [`landscape`](#landscape) |
| Todos and hidden parts | [`todo`](#todo), [`todo-summary`](#todo-summary), [`internal`](#internal), [`draft`](#draft) |
| Files and LaTeX | [`include`](#include), [`raw`](#raw) |

## How to write them

| Form | Written | Content |
|---|---|---|
| block | `:::note{title="Hours"}` to `:::` | Markdown and other components |
| single line | `::pagebreak` | none |
| in a sentence | `:badge[DRAFT]` | words with simple formatting |

Options stand in braces, separated by spaces:

| Written | Means |
|---|---|
| `title="Opening hours"` | a value with a space needs quotation marks |
| `severity=high` | other values don't |
| `#plan` | short for `id=plan` |
| `stacked` | short for `stacked=true` |

Two options work on every component:

| Option | Values | Effect |
|---|---|---|
| `audience` | `internal`, `client`, `all` | prints the component only in [this version](../write/profiles.md) of the document |
| `draft` | none | hides the component until you render with `--include-drafts` |

`druck lint` doesn't report an option that a component doesn't have. `druck components --template base --json` prints this list for your version and template, with your own components.

## Boxes

### callout

A box with a coloured title and a line below it.

```markdown
:::callout{variant="warn" title="Heads up"}
Body
:::
```

| Option | Default | Meaning |
|---|---|---|
| `title` | required | the title, plain text |
| `variant` | `info` | `info` and `tip` use the colour `accent`, `warn` uses `warning`, `danger` uses `danger` |
| `accent` | from `variant` | another colour, by its name in the [style](style.md#colours) |

### note, tip, warning, danger, infobox

The callout under shorter names, with the variant already set.

```markdown
:::warning{title="Hot surface"}
The top of the espresso machine gets very hot.
:::
```

| Name | Variant |
|---|---|
| `note` | `info` |
| `tip` | `tip` |
| `warning` | `warn` |
| `danger` | `danger` |
| `infobox` | `info`, another name for `note` |

They take the options of [`callout`](#callout).

### pullquote

A quotation in large italics.

```markdown
:::pullquote{attribution="Ada Lovelace"}
The Analytical Engine weaves algebraic patterns.
:::
```

| Option | Default | Meaning |
|---|---|---|
| `attribution` | none | who said it |
| `accent` | `accent` | the colour of the line beside it |

## Figures, charts and code

### figure

An image or other content with a caption and a number. More in [Figures](../write/figures.md).

```markdown
:::figure{caption="System overview" id="arch"}
![](diagram.png)
:::
```

| Option | Default | Meaning |
|---|---|---|
| `caption` | required | the text below it, plain text |
| `id` | none | a name for [`:ref`](#ref) |

### chart

A chart from a table, a `csv` code block or a CSV file. [Charts](../write/charts.md) has an example of every type.

```markdown
:::chart{type=bar caption="Findings by severity" id=sev}
| Area | High | Low |
|------|------|-----|
| Network | 3 | 2 |
:::
```

With `src`, the chart is a single line: `::chart{type=line src="visitors.csv"}`.

For all types:

| Option | Default | Meaning |
|---|---|---|
| `type` | required | `bar`, `line`, `pie`, `scatter`, `radar`, `waterfall` or `risk-matrix` |
| `caption` | none | text below it, which makes the chart a numbered figure |
| `id` | none | a name for [`:ref`](#ref). Needs `caption`. |
| `src` | none | a CSV file, from the folder of the Markdown file |
| `numberformat` | the document's | `point` or `comma`, how the data is written |
| `height` | `0.35` | share of the text height, up to 1 |
| `show-data` | off | prints the data as a table below the chart |

For all types except `risk-matrix`:

| Option | Default | Meaning |
|---|---|---|
| `x` | first column | the column with the groups |
| `y` | all other columns | the columns with values, separated by commas |
| `title` | none | text above the chart |
| `unit` | none | unit after the values |

For charts with axes, which are `bar`, `line`, `scatter` and `waterfall`:

| Option | Default | Meaning |
|---|---|---|
| `xlabel`, `ylabel` | none | titles of the axes |
| `ymin`, `ymax` | from the data | range of the value axis |
| `width` | `1` | share of the text width, up to 1 |

For charts with several colours, which are `bar`, `line`, `pie`, `scatter` and `radar`:

| Option | Default | Meaning |
|---|---|---|
| `legend` | `auto` | `auto`, `none`, `right` or `below` |
| `colors` | from the style | names of colours in the [style](style.md#colours), separated by commas |

For one or a few types:

| Option | Default | Meaning |
|---|---|---|
| `stacked` | off | `bar`: puts the series on top of each other |
| `horizontal` | off | `bar`: draws the bars from left to right |
| `values` | off | `bar`, `line`, `pie`: prints the values. Pie charts print percentages without it. |
| `markers` | on | `line`: `markers=false` hides the points |
| `donut` | off | `pie`: draws a ring |
| `label` | none | `scatter`: the column with the text at each point |
| `max` | from the data | `radar`: the value of the outer ring |

For `risk-matrix`:

| Option | Default | Meaning |
|---|---|---|
| `likelihood`, `impact` | from `lang` | the columns with the two values |
| `id-column` | `ID` | the column with the short names |
| `levels` | `5` | the number of levels, 2 to 10 |
| `x-axis` | `impact` | `likelihood` swaps the axes |
| `likelihood-labels`, `impact-labels` | numbers | names of the levels, separated by commas |
| `likelihood-title`, `impact-title`, `key-title` | from `lang` | titles of the axes and of the key |

druckform recognises these words in the data, in upper or lower case. The English words work in every document, the others with their `lang`:

| `lang` | Total in a waterfall chart | Likelihood and impact |
|---|---|---|
| `en` | `total` | `likelihood`, `impact` |
| `de` | `summe` or `gesamt` | `eintrittswahrscheinlichkeit` or `wahrscheinlichkeit`, `auswirkung` |
| `fr` | `total` | `probabilité`, `impact` |
| `es` | `total` | `probabilidad`, `impacto` |
| `it` | `totale` | `probabilità`, `impatto` |
| `nl` | `totaal` | `waarschijnlijkheid`, `impact` |

### code

Code from a file, in colour. More in [Code](../write/code.md#code-from-a-file).

```markdown
::code{src="deploy/nginx.conf" lang=nginx lines="10-40" highlight="12"}
```

| Option | Default | Meaning |
|---|---|---|
| `src` | required | the file, from the folder of the Markdown file |
| `lang` | from the file name | the language |
| `lines` | the whole file | `10-40`, `10-` or `-20` |
| `highlight` | none | lines to mark, such as `3,5-7`, by their number in the file |
| `numbers` | on with `lines` or `highlight` | line numbers. `numbers=false` turns them off. |

Code blocks in the document take `highlight`, `numbers` and `start`, the number of the first line:

````markdown
```yaml {start=10 highlight=11}
opening:
  sunday: closed
```
````

## References and lists

### ref

The number of a figure, table, section or other component.

```markdown
See :ref[arch] for the layout.
```

| Option | Default | Meaning |
|---|---|---|
| `kind` | `fig` | `fig` for figures and charts, `tab` for tables, `section` for headings, or the kind of another component, such as `finding` of the consulting kit |
| `show` | `number` | `title` prints the title of a section instead of its number |

For a section, write the id of the heading, the path of an included file, or both: `:ref[menu]{kind=section}`, `:ref[drinks.md#tea]{kind=section}`.

### list-of-figures

A list of all figures and charts that have a caption, with their pages.

```markdown
::list-of-figures
```

### list-of-tables

The same for tables.

```markdown
::list-of-tables
```

### footnote

A note at the bottom of the page.

```markdown
The figure is provisional:footnote[Measured on 2026-08-17.].
```

## Terms and key data

### term

Marks a word that the [glossary](../write/glossary.md) explains.

```markdown
The :term[API] is documented.
```

| Option | Default | Meaning |
|---|---|---|
| `key` | the marked word | the entry in the glossary, if it is spelled differently |

In headings, table headers, captions of tables, links and todos, the term prints as normal text.

### glossary

The list of all terms that the document uses, from the files that `glossary` in the frontmatter names.

```markdown
::glossary{pages=true}
```

| Option | Default | Meaning |
|---|---|---|
| `pages` | `false` | `true` adds the page of the first use |

### deflist

Terms in bold with their explanations.

```markdown
::deflist{pairs="Token=A named style value; Template=A named set of components"}
```

| Option | Default | Meaning |
|---|---|---|
| `pairs` | required | pairs of a name and a value, `name=value`, separated by semicolons. Plain text. |

### metadata

A small table with key data. It takes the same option.

```markdown
::metadata{pairs="Client=Acme GmbH; Date=2026-08-17; Status=Draft"}
```

| Option | Default | Meaning |
|---|---|---|
| `pairs` | required | as for [`deflist`](#deflist) |

### changelog

A table of the versions in [`changelog` in the frontmatter](../write/glossary.md#changelog).

```markdown
::changelog
```

| Option | Default | Meaning |
|---|---|---|
| `version`, `date`, `change`, `author` | from `lang` | another heading for this column |

### badge

A short coloured label.

```markdown
Status: :badge[DRAFT]
```

| Option | Default | Meaning |
|---|---|---|
| `accent` | `accent` | the colour, by its name in the style |

## Pages

### pagebreak

Starts a new page.

```markdown
::pagebreak
```

### landscape

Turns its content on its side, on pages of its own.

```markdown
:::landscape
A wide table or diagram.
:::
```

It can't stand inside another component.

## Todos and hidden parts

[Drafts and profiles](../write/profiles.md) explains how these work together.

### todo

An open point. It prints only in the internal version.

```markdown
Revenue is :todo[confirm the figure]{who=ana} up on last year.
```

| Option | Default | Meaning |
|---|---|---|
| `who` | none | the person who takes care of it |

`::todo[...]` on a line of its own and `:::todo` around a paragraph work too.

### todo-summary

A list of all open points with their pages, in the internal version.

```markdown
::todo-summary
```

### internal

A part that prints only in the internal version.

```markdown
:::internal
We earn 20 % on this offer.
:::
```

### draft

A part that prints only with `--include-drafts`.

```markdown
:::draft{note="Ask Ben for the price"}
We can also bring cake for 50 guests.
:::
```

| Option | Default | Meaning |
|---|---|---|
| `note` | none | a reminder for you, which prints as a todo in the internal version |

## Files and LaTeX

### include

Puts another Markdown file in this place. More in [Several files](../write/several-files.md).

```markdown
::include[chapters/drinks.md]{shift=1}
```

| Option | Default | Meaning |
|---|---|---|
| `shift` | `0` | moves the headings of the file down by this number of levels |

Included files can include others, up to 10 levels deep.

### raw

Passes LaTeX code to the document unchanged.

```markdown
:::raw{format=latex}
\begin{center}
Closed on public holidays
\end{center}
:::
```

| Option | Default | Meaning |
|---|---|---|
| `format` | required | `latex`. With another value or none, the block doesn't print. |

For a short piece of code, there are two more forms:

```markdown
::raw[\vspace{1cm}]{format=latex}

We roast:raw[\textsuperscript{2}]{format=latex} our beans twice.
```

## Markdown elements

Tables, lists, headings, images, quotes, code blocks and lines are components too. Their names start with `block:`, and they can't be written in a document. The same goes for `document`, the page layout. A template can [redraw them](../extend/override.md#markdown-elements) and [change the layout](../design/page-layout.md).
