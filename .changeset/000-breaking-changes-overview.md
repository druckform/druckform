---
"@druckform/core": minor
---

**This release has breaking changes.** Read these before upgrading. Each line
names the entry below whose **Breaking changes** section has the details:

- **Component aliases / `ctx.color()`:** `RenderCtx` needs `color(name)`; aliases resolve against the final component in the template chain; re-declaring an alias merges its defaults over the inherited ones.
- **Version history / PDF metadata:** frontmatter scalars are kept as written (`version: 1.0` stays `"1.0"`); `True`/`FALSE` normalise to `"true"`/`"false"`; plain lists appear in `ctx.frontmatter`; `changelog` is a reserved frontmatter key; explicit YAML tags (`!!int`) and merge keys (`<<:`) are no longer supported.
- **Headings and links between files:** `.md` links to included files become internal links; a trailing `{#id}` on a heading is consumed; `RenderCtx` needs `resolveSection`; templates overriding `block:heading` must emit `\label{element.id}`.
- **Glossary:** `glossary` is a reserved frontmatter key; inline directive content matches brackets by balance; `RenderCtx` needs `glossary`.
- **Landscape pages / breaking tables:** base tables are `xltabular` and break across pages (every table's LaTeX changes); tables inside boxes or at the start of a list item keep the old non-breaking output.
- **Multi-file documents:** HTML comments are removed; `include` is a reserved directive name; `druck lint` no longer fails on warnings alone; `Finding` gains `file` and text output shows `file:line`; a line with only `![[note]]` or `![](x.md)` is an include, and a missing target fails the render.
- **MCP removal:** `druck mcp`, the `druckform-mcp` binary in the Docker image, `DRUCKFORM_JOBS_DIR` and `/work/jobs` are gone.
- **Table captions / language:** a `{...}` paragraph directly after a table is consumed as table attributes; the `block:table` payload gains a required `attrs`.
- **Client and internal versions:** the default profile is `client` (internal content, drafts and todos hidden; `druck lint` fails on open todos); `internal` and `draft` are reserved directive names; `audience` and `draft` are engine attributes on every directive; invalid `audience` values (in documents or template defaults) are errors; an unclosed code fence is a lint error; `RenderCtx` needs `profile` and `includeDrafts`; `composeDocument` takes a trailing `visibility`; `todo` and `todo-summary` are engine-managed; directive lines inside fenced code are no longer parsed.
