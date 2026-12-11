---
"@druckform/core": minor
---

Documents can be split across several Markdown files with `::include`, and
findings now say which file they come from.

**Breaking changes**

- **HTML comments are removed instead of rendered.** `<!-- ... -->` in a
  document no longer reaches the output. Comments inside fenced code, inline
  code and `:::raw` bodies are kept.
- **`include` is a reserved directive name**, like `raw`. A template component
  named `include` can no longer be invoked from a document.
- **`druck lint` no longer fails on warnings alone.** It exits non-zero only
  for findings with severity `error`. Use the new `--strict` flag to keep the
  old behaviour.
- **`Finding` gains an optional `file`, and text output shows `file:line`.**
  Findings are formatted `component file:line: message` when `file` is set.
  Tools that parse the text output should read `--json` instead.
- **A line consisting only of `![[Some note]]` or `![](x.md)` is now an
  include.** It used to render as literal text or an image. A missing target
  now fails the render ("include: ... not found"). Put other text on the same
  line, or place the embed in a fenced block, to keep it literal.

**New**

- `::include[path]{shift=N}` pulls another Markdown file into the document.
  Paths are relative to the including file, `shift` raises heading levels,
  includes nest, and cycles, missing files and excessive depth are reported as
  errors with file and line. Only the root file's frontmatter is used.
- Obsidian embeds `![[name]]` and `![](name.md)` on a line of their own act as
  includes. `![[name|alias]]`, `![[name#heading]]`, embeds sharing a line with
  other text and embeds inside fenced code stay plain text.
- An unterminated `<!--` keeps its text and now produces a warning.
- Parse-time warnings (ignored frontmatter in an included file, a file included
  twice, unshiftable setext headings) appear in `druck lint` findings and in a
  new `warnings` array of the render contract.
- LaTeX errors map back to the right file and line in included files.
