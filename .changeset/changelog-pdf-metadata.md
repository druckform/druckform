---
"@druckform/core": minor
---

Documents can carry a version history from the frontmatter and set the PDF's
document properties.

**Breaking changes**

- **Frontmatter scalars are kept exactly as written.** `version: 1.0` is now
  `"1.0"` (it used to be `"1"`), numbers keep their written form, and an
  unquoted date such as `2026-12-11` is kept (it used to be dropped).
- **`True` and `TRUE` normalise to `"true"`, `False` and `FALSE` to `"false"`.**
  Only plain (unquoted) values are normalised; quoted values stay verbatim.
- **A list of plain values under any key now appears in `ctx.frontmatter`**,
  joined with `, ` (`author: [a, b]` reads as `a, b`). It used to be dropped.
- **`changelog` is now a reserved frontmatter key**, checked in every template:
  a value that is not a list of entries is an error in lint and stops render.
- **Explicit YAML tags** (for example `!!int`, `!!str`) in frontmatter are no
  longer supported, and merge keys (`<<: *anchor`) no longer merge.

**New**

- `::changelog` renders the frontmatter `changelog:` list (`version`, `date`,
  `change`, optional `author`) as a table. Headings follow `lang` and can be
  overridden with params. It breaks across pages with a repeated header and
  stays on one page inside a box. `druck lint` and render report a malformed
  list.
- PDF title, author, subject, keywords and language are set from the
  frontmatter `title`, `author`, `subtitle`, `keywords` and `lang` for every
  template. A template's own `\hypersetup` overrides them.
- `ctx.frontmatterData` gives components the structured frontmatter (lists and
  nested maps), typed `FrontmatterValue` and exported from `@druckform/core`.
  `ctx.frontmatter` keeps its type.
