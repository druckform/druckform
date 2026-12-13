---
"@druckform/core": minor
---

Documents can define terms in YAML files, mark their uses, and print a
generated glossary.

**Breaking changes**

- **`glossary` is now a reserved frontmatter key**, checked in every template.
  A custom template that used `glossary` for something else must rename the key.
- **Inline directive content now matches brackets by balance.**
  `:badge[a [b] c]` takes `a [b] c` as its content (it used to end at the first
  `]`). Inline directives inside link text now work; they used to fail to parse.
- **`RenderCtx` gains a required `glossary` field.** Code that builds a
  `RenderCtx` itself (for example component tests) must add
  `glossary: emptyGlossaryView()`.

**New**

- `:term[API]` (optionally `{key=...}`) marks a glossary term: the first use is
  italic, and every use links to the entry when the document has a `::glossary`.
  It stays plain in headings, table headers, table captions and link text.
- `::glossary` prints the sorted terms with their definitions from the
  frontmatter `glossary:` files; `pages=true` adds the page of each first use.
  `druck lint` and render report missing files, bad YAML, overrides and
  undefined terms.
- `ctx.glossary` (`GlossaryView`, `GlossaryEntry`) and `ctx.plainContext` give
  components access to the glossary; `ctx.glossary.keyOf(content, key?)` gives
  a term's headword, and `emptyGlossaryView()` is exported from `@druckform/core`.
- The Docker relay mounts the directories of the glossary files.
