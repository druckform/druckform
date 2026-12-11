---
"@druckform/core": minor
---

Headings get ids, Markdown links between included files become internal links,
and `:ref{kind=section}` refers to a section by number or title.

**Breaking changes**

- **`.md` links to included files become internal links.** Links that resolve
  to an included file or heading are now cross-references; internal links that
  cannot be resolved render as plain text with a warning instead of a dead
  `\href`. Same-file `[t](#anchor)` links (previously `\href{\#anchor}`) now
  become internal links or plain text. URLs with a scheme and other relative
  links are unchanged.
- **A trailing `{#id}` on a heading is consumed as its id.** It is removed from
  the heading text.
- **`RenderCtx` gains a required `resolveSection`.** Code that builds its own
  `RenderCtx` must add it.
- **Templates overriding `block:heading` must emit `\label{element.id}`.**
  `druck doctor` warns when a TS/JS override never reads `element.id`.

**New**

- Heading ids: explicit `{#id}` or a GitHub-style slug, unique per file, with a
  LaTeX label on every heading. Headings hidden by the profile are not targets.
- Links `[t](file.md)`, `[t](file.md#id)` and `[t](#id)`; the anchor may be the
  heading text (Obsidian style).
- Frontmatter `xref-page: "true"` adds ` (p. N)` after internal links; the
  prefix is the `\druckPageRefText` macro (default `p.`), which templates can
  `\renewcommand`.
- `:ref[target]{kind=section}` prints the section number, `show=title` the
  title.
- Link warnings in `druck lint` and render: file not included, unknown anchor,
  target hidden in profile, no heading to link to, unresolved section
  reference, duplicate heading id.
- `RenderCtx.directiveContent` exposes the raw `[content]` of the inline
  directive being rendered.
