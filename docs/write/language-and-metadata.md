---
title: Language and metadata
description: Set the title, cover page, table of contents, language and PDF properties at the start of a document.
---

You describe the document in the block at its start, the frontmatter: its title, its language, and whether it has a cover page and a table of contents.

```markdown
---
title: Plan für das Café
subtitle: Von der Miete bis zur Eröffnung
author: Ada Example
date: 1. März 2027
lang: de
cover: true
toc: true
keywords: [Café, Eröffnung]
---

# Überblick

Das Café öffnet im Mai.

# Kosten

| Posten | Euro |
|--------|-----:|
| Ofen   | 2400 |
| Stühle |  900 |

{caption="Kosten vor der Eröffnung"}
```

This document has a cover page, a contents page with the heading "Inhaltsverzeichnis", and a table with the caption "Tabelle 1".

## Title and contents

| Key | Effect |
|---|---|
| `title` | Prints the title at the top of the first page |
| `subtitle`, `author`, `date` | Print below the title. They need a `title`. |
| `cover: true` | Puts the title on a page of its own |
| `toc: true` | Adds a table of contents after the title |

druckform prints the date as you write it and doesn't fill it in for you. These keys work with the bundled templates. Other templates can have keys of their own.

## Language

`lang` sets the language of the words that druckform adds, such as "Table" and "Contents". It also sets the hyphenation and the decimal sign in charts.

| `lang` | Language | Decimal sign in charts |
|---|---|---|
| `en` | English | point |
| `de` | German | comma |
| `fr` | French | comma |
| `es` | Spanish | comma |
| `it` | Italian | comma |
| `nl` | Dutch | comma |

Without `lang`, these words are in English. `numberformat: point` or `numberformat: comma` changes the decimal sign in charts.

## PDF properties

PDF viewers show the title of the document instead of the file name, and search tools find its author and keywords. druckform takes them from the frontmatter:

| Key | PDF property |
|---|---|
| `title` | Title |
| `subtitle` | Subject |
| `author` | Author |
| `keywords` | Keywords |
| `lang` | Language |

`author` and `keywords` can be lists, as in the example.

## Figure and table numbers

Figures and tables are numbered 1, 2, 3 through the whole document. With `figure-numbering: section` the numbers start again in each chapter: Figure 1.1, 1.2, 2.1.

## Write values safely

The frontmatter is YAML. Put a value in quotation marks if it contains a colon followed by a space, or a `#` after a space:

```yaml
title: "Café plan: from rent to opening"
```

## All keys

| Key | See |
|---|---|
| `title`, `subtitle`, `author`, `date`, `cover`, `toc` | [Title and contents](#title-and-contents) |
| `lang`, `numberformat` | [Language](#language) |
| `keywords` | [PDF properties](#pdf-properties) |
| `figure-numbering` | [Figure and table numbers](#figure-and-table-numbers) |
| `table-numeric-align` | [Tables](tables.md#column-widths-and-alignment) |
| `xref-page` | [Page numbers after links](text.md#add-page-numbers-for-print) |
| `glossary`, `changelog` | [Glossary and changelog](glossary.md) |
| `profile`, `drafts`, `watermark` | [Drafts and profiles](profiles.md) |
| `template` | [Your first document](../start/first-document.md#what-next) |
| `use` | Names the kits whose components the document uses. Kits are packages that you install with `druck kit add`. |
