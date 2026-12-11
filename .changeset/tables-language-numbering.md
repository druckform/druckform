---
"@druckform/core": minor
---

Tables get captions, ids, column widths and styles; documents get a language
and per-section numbering for figures and tables.

**Breaking changes**

- **A `{...}` paragraph directly after a table is now table attributes.** It is
  consumed (parsed as `caption`, `#id`, `widths`, classes) and no longer
  printed. Only the first such paragraph is consumed; a `{...}` paragraph
  anywhere else stays ordinary text.
- **The `block:table` element payload gains a required `attrs`**
  (`{ caption?, id?, widths?, classes }`). Overrides that ignore it keep
  working and render no caption. Code that builds its own table `BlockElement`
  must add it.

**New**

- Table attribute line `{caption="..." #id widths="1,3" .compact .numeric}`
  after a table (blank line between). Base renders the caption above the table
  (`\captionof{table}`, kept together with the table), labels it `tab:<id>`,
  turns `widths` into relative column widths, and supports `.compact` and
  `.numeric` (right-aligns numeric columns). Adds the `capt-of` package to
  `block:table`.
- `:ref[id]{kind=tab}` refers to a captioned table by number.
- `::list-of-figures` and `::list-of-tables` leaf components.
- Frontmatter `lang` (`en`, `de`, `fr`, `es`, `it`, `nl`) switches LaTeX's
  generated labels and hyphenation through babel (shorthands off, so quote
  characters print as typed). Unknown values are an error.
  A template that loads babel or polyglossia itself conflicts with it.
- Frontmatter `figure-numbering: section` numbers figures and tables per
  level-1 section (`2.1`, `A.1` in an appendix); default `global` is unchanged.
- Frontmatter `table-numeric-align: "true"` applies `.numeric` to every table.
- `druck lint` and render report: `widths` count mismatch or non-positive
  values, a table `#id` without caption, unknown table attributes, unresolved
  `kind=tab` references, unknown `lang`, invalid `figure-numbering`.
