---
title: Callouts and other components
description: Use callouts, pull quotes, definition lists, badges, page breaks and landscape pages.
---

Components add things to a document that Markdown has no syntax for, such as a callout or a page on its side.

```markdown
# Your first week

Status: :badge[DRAFT]

:::note{title="Opening hours"}
We open at **8:00** and close at 18:00.

- Monday is closed.
- On Sunday we open at 9:00.
:::

:::warning{title="Hot surface"}
The top of the espresso machine gets very hot.
:::

:::pullquote{attribution="Ada Example"}
Good coffee starts with a clean machine.
:::
```

## How to write a component

There are three forms. They differ in the number of colons:

| Form | Example | Used for |
|---|---|---|
| block | `:::note{title="Hours"}` to `:::` | content of several lines |
| single line | `::pagebreak` | something without content of its own |
| in a sentence | `:badge[DRAFT]` | a few words in the text |

Options stand in braces, separated by spaces. Put a value in quotation marks if it contains a space: `title="Opening hours"`.

Blocks can contain Markdown and other components. To make nesting easier to read, give the outer block more colons, at its start and its end:

```markdown
::::note{title="Cleaning"}
Clean the machine every evening.

:::danger{title="Unplug it first"}
Water and electricity don't mix.
:::
::::
```

`druck lint` reports unknown components, missing options and blocks without an end. The [component reference](../reference/components.md) has all options. This [command](../reference/commands.md#druck-components) lists them for a template, with an example for each:

```bash
druck components --template base --json
```

## Callouts

A callout has a coloured title, a line and any content. Choose one by its name:

| Name | Colour | Used for |
|---|---|---|
| `:::note` | blue | extra facts |
| `:::tip` | blue | advice |
| `:::warning` | orange | something that can go wrong |
| `:::danger` | red | serious harm or loss |

The colours are those of the `base` template. Other templates and [styles](../design/styles.md#colours) can change them.

`title` is required. `accent` sets another colour by its name in the [style](../reference/style.md#colours): `:::note{title="Hours" accent=danger}`. Every style has `accent`, `warning` and `danger`. A name that the style doesn't have stops the render.

## Pull quotes

`:::pullquote` prints a sentence in large italics. `attribution` is optional and names the person who said it.

## Badges

`:badge[DRAFT]` prints a short coloured label. `:badge[LATE]{accent=danger}` uses another colour.

## Definition lists and key data

Both take pairs of a name and a value, separated by semicolons. The text is plain, without Markdown:

```markdown
::metadata{pairs="Café=Corner café; Opening=1 May 2027; Status=Plan"}

::deflist{pairs="Crema=The foam on an espresso; Lungo=An espresso with more water"}
```

`::metadata` prints a small table, for example at the start of a document. `::deflist` prints each term in bold with its explanation after it. For terms that you use throughout a document, make a [glossary](glossary.md).

## Page breaks

`::pagebreak` on a line of its own starts a new page.

## Landscape pages

`:::landscape` turns its content on its side. Use it for wide tables and diagrams:

````markdown
# Plan

The next page shows the whole plan.

:::landscape
```mermaid
flowchart LR
  rent[Rent the room] --> build[Build the kitchen] --> buy[Buy furniture]
  buy --> train[Train the team] --> test[Test day] --> open[Open]
```
:::
````

The content starts on a new page, and so does the text after it. Images, tables and diagrams use the full width of the turned page. You can put a figure inside `:::landscape`, but not `:::landscape` inside another component.

## More components

These have pages of their own: [figures](figures.md), [charts](charts.md), [code from files](code.md#code-from-a-file), [glossaries and changelogs](glossary.md), [todos and internal notes](profiles.md). [Kits](../kits/use.md) are packages with more components, for example for [audit reports](../kits/consulting.md).

## LaTeX

druckform uses LaTeX to typeset documents. If you know LaTeX, `:::raw` passes your code to it unchanged:

```markdown
:::raw{format=latex}
\begin{center}
Closed on public holidays
\end{center}
:::
```

`format=latex` is required. Without it the block doesn't print.
