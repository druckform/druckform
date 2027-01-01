# @druckform/core

druckform turns Markdown into typeset PDFs: offers, reports, letters and handbooks with a cover page, numbered figures, tables, charts and diagrams. You write plain text, and a template takes care of the look. LaTeX sets the pages, but you don't need to know it.

This package contains the command line tool `druck`.

## Install

You need Node.js 22.13 or later and [Docker](https://docs.docker.com/get-started/get-docker/), which has to be running. druckform typesets in a Docker image, so you don't install LaTeX.

```bash
npm install -g @druckform/core
```

## Make a PDF

Save this as `menu.md`:

```markdown
---
title: Breakfast at the corner café
template: report
---

# Menu

:::note{title="Opening hours"}
We serve breakfast from **8:00** to 11:30.
:::

| Dish             | Price |
|------------------|------:|
| Porridge         |  4.50 |
| Eggs on toast    |  6.80 |
```

Check it, and make the PDF:

```bash
druck lint menu.md
druck render menu.md
```

The result is `menu.pdf`. The first render downloads the image, which takes a while.

`note` is a component. `druck components --template base` lists the others, and `druck --help` lists all commands.

## Use it with Claude Code

The plugin teaches Claude to write druckform documents and to run `druck`:

```
/plugin marketplace add druckform/druckform
/plugin install druckform@druckform
```

## Documentation

The guides are on GitHub:

- [Write documents](https://github.com/druckform/druckform/blob/main/docs/write/text.md)
- [Styles and templates](https://github.com/druckform/druckform/blob/main/docs/design/styles.md)
- [Kits](https://github.com/druckform/druckform/blob/main/docs/kits/use.md)
- [Write components](https://github.com/druckform/druckform/blob/main/docs/extend/first-component.md)
- [Commands](https://github.com/druckform/druckform/blob/main/docs/reference/commands.md) and [error messages](https://github.com/druckform/druckform/blob/main/docs/reference/errors.md)

The source is on [GitHub](https://github.com/druckform/druckform). License: MIT.
