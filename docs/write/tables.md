---
title: Tables
description: Give a Markdown table a caption and a number, set its column widths and refer to it in the text.
---

You write tables in ordinary Markdown. One line below the table adds a caption with a number, column widths and alignment.

```markdown
# Furniture

Table :ref[furniture]{kind=tab} lists what we still have to buy.

| Item   | Note                                | Quantity |
|--------|-------------------------------------|----------|
| Chairs | Stackable, for inside and outside   | 24       |
| Tables | Round, for two people               | 8        |
| Shelf  | Oak, fits the wall behind the till  | 1        |

{caption="Furniture to buy" #furniture widths="1,4,1" .numeric}
```

The line in braces is the attribute line. It needs an empty line above it, and nothing else may stand on it. It doesn't print.

## Attributes

| Attribute | Effect |
|---|---|
| `caption="..."` | Prints a numbered caption above the table. It can contain Markdown. |
| `#furniture` | Names the table so that you can refer to it. Needs a caption. |
| `widths="1,4,1"` | Sets the widths in relation to each other. The second column is four times as wide as the first. |
| `.numeric` | Aligns columns that contain only numbers to the right |
| `.compact` | Uses a smaller font and less space between the rows |

Every attribute is optional. A table without an attribute line has no caption and no number.

## Refer to a table

`:ref[furniture]{kind=tab}` prints the number of the table. You write the word "Table" yourself. If no table has this id, `??` appears in the PDF and `druck lint` warns.

## Column widths and alignment

A table is always as wide as the text. Without `widths` all columns are equally wide, and long text wraps inside its cell. A single long word doesn't wrap and can run into the next column, so give such a column more width.

Colons in the line below the header align a column: `:---` left, `:---:` centred, `---:` right. They take priority over `.numeric`. Numbers may have a sign, a decimal point or comma, and a unit, as in `82.0 %`.

To align the number columns of every table, set this in the frontmatter:

```yaml
table-numeric-align: true
```

## Long and wide tables

A table that doesn't fit on the page continues on the next one and repeats its header there. Inside a figure or a pull quote it can't break.

Put a table with many columns on landscape pages:

```markdown
# Opening hours

The next page shows when we are open.

:::landscape
| Week | Monday | Tuesday | Wednesday | Thursday | Friday | Saturday | Sunday |
|------|--------|---------|-----------|----------|--------|----------|--------|
| 1    | closed | 8 to 18 | 8 to 18   | 8 to 18  | 8 to 22 | 9 to 22 | 9 to 18 |
| 2    | closed | 8 to 18 | 8 to 18   | 8 to 20  | 8 to 22 | 9 to 22 | 9 to 18 |

{caption="Opening hours in the first two weeks"}
:::
```

The rest of the document stays upright. [Landscape pages](components.md#landscape-pages) has the details.

## List all tables

`::list-of-tables` on a line of its own prints a list of all tables that have a caption, with page numbers.

## Formatting in cells

Cells can contain bold text, code, links and footnotes. Write `\|` for a vertical bar. A cell can't contain a line break, a list or a second paragraph. Keep footnotes out of the header, because they repeat on every page of a long table.
