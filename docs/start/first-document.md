---
title: Your first document
description: Write a short Markdown file, check it, and turn it into a PDF with the druck command.
---

This page takes a Markdown file to a PDF in two commands. It assumes you have [installed druckform](install.md).

## Write the document

Create a file named `document.md`:

````markdown
---
title: Quarterly update
author: Ada Example
---

Sales grew in every region. The table shows the numbers.

# Revenue by region

| Region | Revenue |
|--------|--------:|
| North  |     120 |
| South  |      95 |

:::note{title="Units"}
Figures are in thousands of euros.
:::
````

The block between the two `---` lines is the frontmatter. It holds the document's data, such as its title and author. The template prints them as a title block at the top of the first page, so the text below starts with the body and does not repeat the title. Below the frontmatter is ordinary Markdown, plus one addition: the `:::note` block is a component. Components are druckform's building blocks for things Markdown has no syntax for, such as callouts, figures and charts.

## Check it

```bash
druck lint document.md
```

`lint` reads the document without rendering it and reports problems, such as a component that lacks a required option. Remove `title="Units"` from the note and `lint` stops with an error that names the component, the line and the missing `title`. A clean document prints `✓ No issues found.`

Some problems are only warnings, such as a link to a heading that doesn't exist. `lint` prints them but still counts as successful. With `--strict` it fails on warnings too, which is useful in scripts.

## Render it

```bash
druck render document.md
```

This writes `document.pdf` next to the Markdown file and replaces an older one. The document uses the bundled `base` template, because its frontmatter names no other. Images are looked up in the document's folder.

## What next

Add [tables](../write/tables.md), [images](../write/figures.md), [charts](../write/charts.md) or [callouts](../write/components.md) to your document. Set a cover page, a table of contents and the language in the [frontmatter](../write/language-and-metadata.md).

To see which templates you have, run:

```bash
druck templates
```

A document picks one with `template:` in its frontmatter, for example `template: report`. The `--template` option of `druck render` overrides it for a single run. You can also [make your own](../design/templates.md).
