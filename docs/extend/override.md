---
title: Redraw components and Markdown elements
description: Change how tables, code, images, charts and components look, and set other defaults.
---

In your own [template](../design/templates.md) you can change how everything in a document looks, including what Markdown itself produces, such as tables and code blocks. Documents stay as they are.

This template gives tables a coloured header. Create it in a [project](../design/projects.md):

```bash
mkdir cafe
cd cafe
echo "template: cafe" > druckform.yaml
druck new template --name cafe
```

`templates/cafe/template.yaml`:

```yaml
name: cafe
description: "Documents of the corner café."
extends: base
style:
  tokens:
    colors:
      accent: "#00695C"
components:
  "block:table":
    source: components/table.ts
```

`templates/cafe/components/table.ts`:

```ts
import type { BlockElement, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});

export const meta = {
  name: "block:table",
  description: "Table with a coloured header.",
  acceptsChildren: false,
  ref: "tab",
  requiredTokens: ["accent"],
};

export const preamble = `\\usepackage{tabularx}
\\usepackage{array}
\\usepackage{colortbl}
\\usepackage{capt-of}`;

const columns = { left: "\\raggedright", center: "\\centering", right: "\\raggedleft" };

export function render(
  _params: unknown,
  _children: string,
  ctx: RenderCtx,
  element?: BlockElement,
): string {
  if (element?.kind !== "table") return "";
  const { caption, id } = element.attrs;
  const spec = element.alignments
    .map((align) => `>{${columns[align ?? "left"]}\\arraybackslash}X`)
    .join("");
  const head = element.header.map((cell) => `\\textcolor{white}{\\textbf{${cell}}}`).join(" & ");
  const rows = element.rows.map((row) => `${row.join(" & ")} \\\\ \\hline`);
  const label = id === undefined ? "" : `\\label{${ctx.label(id)}}`;
  return [
    "\\par\\medskip\\noindent\\begin{minipage}{\\linewidth}",
    ...(caption === undefined ? [] : [`\\captionof{table}{${caption}}${label}\\vspace{4pt}`]),
    "\\renewcommand{\\arraystretch}{1.3}",
    `\\begin{tabularx}{\\linewidth}{${spec}}`,
    `\\rowcolor{${ctx.color("accent")}} ${head} \\\\`,
    ...rows,
    "\\end{tabularx}",
    "\\end{minipage}\\par\\medskip",
  ].join("\n");
}
```

`menu.md`:

```markdown
# Prices

Table :ref[drinks]{kind=tab} lists our drinks.

| Drink      | Size   | Price |
|------------|:------:|------:|
| Espresso   | 30 ml  |  2.20 |
| Flat white | 150 ml |  3.40 |
| *Lungo*    | 60 ml  |  2.60 |

{caption="Drinks & prices" #drinks}
```

Check the template and render the document:

```bash
druck doctor --template cafe
druck render menu.md
```

[Components in TypeScript](component-code.md) explains how such a file is built.

## What can be changed

| What | How |
|---|---|
| The defaults of a component | [`extends` and `defaults`](#change-defaults) in `template.yaml` |
| The look of a component | [a file with its name](#redraw-a-component) |
| Tables, code, images and other Markdown | [an entry such as `block:table`](#markdown-elements) and a file |
| Charts | [your own `chart`](#charts) |
| A component of a kit | [`overrides`](#components-of-kits) in `template.yaml` |
| Header, footer and cover page | [the component `document`](../design/page-layout.md) |
| A letterhead or another part of the page layout | [a file with its name](../design/page-layout.md#parts-that-other-templates-can-change) |

## Change defaults

You often need no code. An entry under `components` sets the defaults of a component, or adds one under a new name:

```yaml
components:
  pullquote:
    extends: base.pullquote
    defaults: { accent: warning }
  tasting-note:
    extends: base.callout
    defaults: { variant: tip, title: Tasting note }
    description: "How a coffee tastes."
    example: |
      :::tasting-note
      Chocolate and orange.
      :::
```

`pullquote` keeps its name and gets another colour. `tasting-note` is a new component that looks like a callout. If you redraw `callout`, `tasting-note` changes too, and so do `note`, `tip`, `warning` and `danger`.

`defaults` can also set `audience`: with `audience: internal`, a component prints only in the [internal version](../write/profiles.md).

`extends` names a template and one of its components. The component has to come from a parent template or stand higher up in the same file.

## Redraw a component

Put a file with the name of the component into the folder `components` of the template. druckform finds it there, so it needs no entry in `template.yaml`. [Templates](../design/templates.md#redraw-a-component) shows this for a badge.

Your version has to accept everything the original accepts: all options, all their values, and content if the original has it. Otherwise documents that use them stop working. `druck doctor` reports what is missing:

```
[error] badge: the override does not accept everything the original component accepts: missing param 'accent'
```

If people can refer to the original with `:ref`, your version keeps the same `kind`, also if it has no `ref` of its own.

[The component reference](../reference/components.md) lists the options. To start from the code of the original, look into the folder [`templates/base/components`](https://github.com/druckform/druckform/tree/main/packages/druckform/templates/base/components) of druckform.

It also reports an option that your version requires and the original doesn't, fewer allowed values, missing content and another `form`.

`druck doctor` doesn't check the LaTeX code. Render a document that uses every component you changed.

## Markdown elements

Seven components draw what Markdown produces. They need an entry in `template.yaml`, as in the example above, because druckform doesn't pick up files with these names by itself. The file name is up to you.

| Component | Draws | What `element` contains |
|---|---|---|
| `block:heading` | headings | `level` from 1 to 6, `id` |
| `block:table` | tables | `alignments`, `header`, `rows`, `attrs` |
| `block:list` | lists and task lists | `ordered`, `start`, `items` with `content` and `task` |
| `block:codeblock` | code blocks and `::code` | `code`, `language`, `lang`, `highlighted`, `attrs` |
| `block:image` | images | `src`, `alt`, `title` |
| `block:blockquote` | quotes | nothing |
| `block:hr` | the line from `---` | nothing |

`element` is the fourth argument of `render`. Check its `kind` first, as in the example. The value is the part of the component's name after the colon.

- Headings and quotes get their text through `children`. Cells of tables and entries of lists contain finished LaTeX code. Don't make them safe again.
- Write `\label{...}` with `element.id` in headings. Links to headings depend on it, and `druck doctor` warns if your code doesn't use it.
- `src` is the path of the image, ready for `\includegraphics`.

You can't add names of your own that start with `block:`, and you can't remove the seven.

A quote needs no data, so YAML is enough. This one has a line on its left:

```yaml
name: block:blockquote
description: "Quote with a line on the left."
params: {}
slots:
  children: true
preamble: |
  \usepackage{mdframed}
emits: |
  \begin{mdframed}[topline=false,rightline=false,bottomline=false,linewidth=2pt,linecolor=druckAccent]
  {{children}}
  \end{mdframed}
```

```yaml
components:
  "block:blockquote":
    source: components/quote.component.yaml
```

### Tables

`element.attrs` holds the values of the [line below the table](../write/tables.md#attributes):

| Field | Content |
|---|---|
| `caption` | the caption as LaTeX code, or `undefined` |
| `id` | the name for `:ref`. `ctx.label(id)` turns it into a label. Needs `ref: "tab"` in `meta`. |
| `widths` | a list of numbers, or `undefined` |
| `classes` | a list with words such as `numeric` and `compact` |

Your code decides which of them have an effect. The table above ignores `widths` and `classes`, and it stays on one page. The one of `base` continues on the next page if it is too long.

### Code blocks

This one prints code on a light background:

```ts
import type { BlockElement, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});

export const meta = {
  name: "block:codeblock",
  description: "Code on a light background.",
  acceptsChildren: false,
};

export const preamble = `\\usepackage{fvextra}
\\usepackage{tcolorbox}
\\definecolor{cafecode}{HTML}{F3F0EA}`;

export function render(
  _params: unknown,
  _children: string,
  _ctx: RenderCtx,
  element?: BlockElement,
): string {
  if (element?.kind !== "codeblock") return "";
  const { numbers, firstLine, highlight } = element.attrs;
  const options = ["commandchars=\\\\\\{\\}", "breaklines", "fontsize=\\small"];
  if (numbers) options.push("numbers=left", "xleftmargin=1.5em", `firstnumber=${firstLine}`);
  if (highlight.length > 0) {
    options.push(`highlightlines={${highlight.join(",")}}`, "highlightcolor=druckCodeHighlight");
  }
  return [
    "\\begin{tcolorbox}[colback=cafecode,colframe=cafecode,sharp corners]",
    `\\begin{Verbatim}[${options.join(",")}]`,
    element.highlighted ?? "",
    "\\end{Verbatim}",
    "\\end{tcolorbox}",
  ].join("\n");
}
```

`highlighted` is the code with colours, for a `Verbatim` of the LaTeX package `fvextra` with the option `commandchars` as above. `code` is the plain text. In `highlighted`, every coloured word stands in `\druckCode{Keyword}{...}`, with the group as the first argument. The groups are `Keyword`, `String`, `Comment`, `Number`, `Function`, `Type`, `Meta`, `Variable`, `Added` and `Removed`. The characters `\`, `{` and `}` are the commands `\druckCodeBS{}`, `\druckCodeLB{}` and `\druckCodeRB{}`. druckform defines all of these commands. `highlight` counts from `firstLine`, so you can pass both on unchanged.

To change only the colours, you need no component. [The style](../reference/style.md#colours-of-code) has a setting for each. Code in a sentence uses `\druckInlineCode`, which you can redefine in a `preamble`:

```latex
\renewcommand{\druckInlineCode}[1]{\textcolor{druckAccent}{\texttt{#1}}}
```

Each group of words in a code block has a command too, such as `\druckCodeStyleComment`. This one prints comments upright instead of in italics:

```latex
\renewcommand{\druckCodeStyleComment}[1]{\textcolor{druckCodeComment}{\druckCodeWrap{#1}}}
```

`\druckCodeWrap` lets long lines wrap.

### Images

Images in `base` use the package `adjustbox`, which keeps them inside the page. This line does the same and adds a thin frame:

```ts
return `\\includegraphics[max width=0.9\\linewidth, max totalheight=\\druckImageMaxHeight, frame]{${element.src}}`;
```

Load the package with `export const preamble = "\\usepackage[export]{adjustbox}";`. Use exactly these options, because charts load it too. `element.title` contains the text in quotation marks after the path, for example `maxheight=0.3`. Your code has to read it if that setting should keep working.

## Charts

druckform reads and checks the data of a chart before your component gets it. `renderChart` draws the usual chart, and you can put something around it. Save this as `components/chart.ts` in the template:

```ts
import { CHART_PREAMBLE, type Component, renderChart, z } from "@druckform/core";

const text = z.string().optional();

export const schema = z.object({ type: z.string(), caption: text, id: text }).catchall(z.string());

export const meta = {
  name: "chart",
  description: "Chart between two lines, if it has no caption.",
  acceptsChildren: true,
  chartData: true,
};

export const preamble = CHART_PREAMBLE;

export const render: Component<typeof schema> = (params, _children, ctx, element) => {
  if (element?.kind !== "chart-data") return "";
  const chart = renderChart(params, element, ctx);
  if (params.caption) return chart; // a figure moves, and the lines would stay behind
  const line = "\\par\\noindent\\rule{\\linewidth}{0.4pt}\\par";
  return `${line}\n${chart}\n${line}`;
};
```

`chartData: true` is required, and a chart can't be written in YAML.

To draw the chart yourself, use the fields of `element`:

| Field | Content |
|---|---|
| `columns`, `rows` | the data as written |
| `headerLatex`, `cellLatex` | the same as LaTeX code |
| `cols` | the numbers of the columns to draw, counted from 0: `x`, the list `y`, and `label`, `id`, `likelihood`, `impact` where a chart has them |
| `dataFormat`, `numberFormat` | `"point"` or `"comma"`: how the data is written, and how to print numbers |
| `lang` | the language of the document |
| `tableLatex` | the data as a table, for `show-data` |

`parseChartNumber(cell, element.dataFormat)` turns a cell into a number.

## Components of kits

To change a component of a [kit](../kits/use.md), name the kit and the component under `overrides`:

```yaml
overrides:
  consulting:
    exec-summary: { defaults: { title: In short } }
    finding: { source: components/finding.component.yaml }
```

An entry takes `source`, `defaults`, `description` and `example`. It works only in documents that use the kit, and it doesn't disturb others. Write the kit's own names, even if a document gives the kit a prefix. If a parent template has an entry for the same component, an entry without `source` adds to it.

This `components/finding.component.yaml` prints a finding of the [consulting kit](../kits/consulting.md) on one line:

```yaml
name: finding
description: "A finding on one line, with its severity in brackets."
params:
  severity: { type: string, required: true }
  id: { type: string, required: true }
  title: { type: string, required: true }
slots:
  children: true
preamble: |
  \makeatletter
  \newcommand{\cafefindinglabel}[1]{\def\@currentlabel{#1}}
  \makeatother
emits: |
  \par\medskip\noindent\textbf{{{id}}: {{title}}} ({{severity}})\par
  \begingroup\cafefindinglabel{{{id}}}\label{{{label}}}\endgroup
  \addcontentsline{fnd}{finding}{\protect\findingentry{{{id}}}{{{severity}}}{{{title}}}}
  {{children}}
example: |
  :::finding{severity=high id=F-01 title="The fridge is too warm"}
  It should be at 7 °C.
  :::
```

Two lines keep other parts of the kit working. `\label{{{label}}}` is the target of `:ref`, and `\addcontentsline` adds the finding to `::findings-summary`. Look into the original for such lines before you redraw a component. For references, use `{{label}}`, or `ctx.label(id)` in TypeScript.

An entry under `components` with the name of a component of the kit is an error in documents that use it.

### A kit component under a new name

```yaml
components:
  blocker:
    extends: consulting.finding
    defaults: { severity: critical }
    description: "A finding that stops us from opening."
```

Every document with this template then has to use the kit. Without `use: [consulting]`, `druck lint` reports that the kit isn't active.

## Remove a component

If your template extends another template of yours, you can remove a component that the other one added:

```yaml
name: plain
extends: cafe
components:
  tasting-note: null
```

Components of `base` and of kits can't be removed.

## What doctor can't see

`druck doctor` compares your component with the original and reports only what it is sure of. It misses:

- labels and entries for lists that your LaTeX code leaves out. `:ref` then prints `??`.
- checks written as code, such as `refine` in zod
- overrides for a kit that isn't installed. It warns about those.

It uses the kits that the template names under `overrides` or `extends`. With `--use`, it checks the template together with other kits:

```bash
druck doctor --template cafe --use consulting
```
