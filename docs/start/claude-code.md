---
title: Use druckform with Claude Code
description: Ask Claude for a document, check the PDF and have it corrected.
---

You describe the document you want, and Claude writes the Markdown, checks it and renders the PDF. This page assumes you have [installed druckform and its plugin](install.md#use-it-with-claude-code).

Start Claude Code in the folder where the document should go, and ask for it:

```
Write a two-page plan for opening a small café and render it
as a PDF with druckform. Include a table with the costs, a bar
chart of the expected sales per month and a warning about the
building permit. Estimate the numbers and mark them as estimates.
```

Claude creates a Markdown file such as `cafe-plan.md` and the PDF `cafe-plan.pdf` next to it.

## What to ask for

Name the content, the length and the reader. Claude knows druckform's building blocks, so you can ask for them in plain words:

- "Add a diagram of the ordering process." See [diagrams](../write/diagrams.md).
- "Show the sales per month as a line chart." See [charts](../write/charts.md).
- "Put the cost table on a landscape page." See [landscape pages](../write/components.md#landscape-pages).
- "Mark everything that is still open as a todo." See [todos](../write/profiles.md#todos).
- "Turn notes.md into a PDF with a cover page and a table of contents."

Say where the facts come from, and name the files that Claude should read. Put images in the folder of the document.

If Claude doesn't use druckform on its own, start your request with `/druckform:druckform`.

## What Claude does

1. It looks up which templates and components you have.
2. It writes or changes the Markdown file.
3. It runs `druck lint` and fixes the problems it reports.
4. It runs `druck render` to write the PDF.

Claude Code asks for your permission before it runs commands, unless your settings allow them. Claude may also tell you that a new version of `druck` is available and offer to install it.

Some templates and components contain program code that needs [extra rights](../extend/permissions.md), such as network access. Claude then asks you to run `druck approve` in a terminal yourself. Read the list it shows [before you agree](../kits/use.md#what-asks-for-your-approval).

## Check the result

Open the PDF and read it. These points are worth a look:

- Facts and numbers, above all those that weren't in your files
- Large charts, which can run over the edge of the page, and tables with many columns
- `??` in the text, which stands for a reference without a target

To check the document yourself, run:

```bash
druck lint cafe-plan.md
```

## Correct it

Tell Claude what to change, and where: "In the cost table, move the oven to the top" or "Shorten the section on staff to one paragraph." Claude edits the Markdown file and renders it again.

You can also edit the Markdown file in any text editor and render it with `druck render cafe-plan.md`. If you ask Claude for further changes later, tell it that you edited the file.

Keep the Markdown file. The PDF is made from it, and every render replaces the PDF.
