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

# Quarterly update

Sales grew in every region. The table shows the numbers.

| Region | Revenue |
|--------|--------:|
| North  |     120 |
| South  |      95 |

:::note{title="Units"}
Figures are in thousands of euros.
:::
````

The block between the two `---` lines is the frontmatter. It holds the document's data, and `title` is required. Below it is ordinary Markdown, plus one addition: the `:::note` block is a component. Components are druckform's building blocks for things Markdown has no syntax for, such as callouts, figures and charts.

## Check it

```bash
druck lint document.md
```

`lint` reads the document without rendering it and reports problems, such as a missing title or a component used with the wrong options. A clean document prints `✓ No issues found.`

## Render it

```bash
druck render document.md
```

This writes `document.pdf` next to the Markdown file and replaces an older one. The document uses the bundled `base` template, because its frontmatter names no other. Images are looked up in the document's folder.

## What next

To see which templates you have, run:

```bash
druck templates
```

A document picks one with `template:` in its frontmatter, for example `template: report`. The `--template` option of `druck render` overrides it for a single run.
