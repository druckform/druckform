# Multi-file documents: include, visibility profiles, cross-file links — design

Status: draft for approval. Target: 0.5.x, delivered in three stages, each releasable.

## Intent

Long documents are written as one Markdown file per chapter, plus an index file.
The same sources must produce two outputs: an internal version that carries todos,
internal notes and drafts, and a client version that carries none of it. Chapters
link to each other with ordinary Markdown links, which work on GitHub and in
Obsidian but are dead in the PDF.

Today this needs a script around `druck`: strip comments, concatenate chapters,
rewrite cross-file links to plain text. The goal is that `druck render index.md`
does all of it, and that nothing internal reaches a client PDF by accident.

## Goals

- `::include` (and Obsidian-style embeds) assemble a document from several files,
  in order, with errors reported as `file:line`.
- Visibility profiles `client` / `internal` decide what is rendered; drafts are
  opt-in; HTML comments never render.
- Every heading gets an id; Markdown links between included files and to anchors
  become working internal PDF links; `:ref{kind=section}` references a heading.
- `druck lint --profile client` is the delivery gate.

## Non-goals

- The `druckform-mcp` package is out of scope (it is being discontinued). No
  sandboxing of include paths for hosted use.
- Per-section figure numbering, table attributes (separate project).
- Including non-Markdown files (code, CSV).
- Transclusion of a single section (`![[file#heading]]`).

## Anti-goals

- Internal content in a client PDF without the author asking for it. The default
  profile is `client`.
- A plain `druck render` that fails on a work-in-progress document: open todos
  warn during render; only lint gates.
- Breaking single-file documents: a document with no includes, no profile syntax
  and no `.md` links renders exactly as today (except HTML comments, see below).

## Constraints

- No new LaTeX packages (the Docker image prewarms a fixed set). `hyperref`
  already provides `\hyperref`, `\nameref`, `\pageref`; the watermark uses the
  LaTeX kernel's `shipout/background` hook with `graphicx`.
- The Docker engine bind-mounts the directory of `--in`. Included files live
  next to the main file or in subfolders of it, so they are visible in the
  container. (An include outside that tree works locally, not under Docker.)
- Frontmatter values are scalars read as strings (`drafts: "true"`).

## Approaches

1. **Expand includes in the parser into one file-aware tree (chosen).** The parser
   follows includes as it reads and splices the included file's parsed nodes in
   place; every node records its file and line. Profile filtering, the heading
   index and lint checks are passes over that tree. Diagrams, components and
   templates keep working on the same tree shape as today.
2. **Concatenate text first, parse once.** What the external script does today,
   with a line-range table back to files. `shift=N` becomes rewriting `#`
   characters, relative image paths must be rewritten, and an unclosed directive
   in one chapter swallows the next. Rejected: every later feature has to undo it.
3. **Move all directive parsing into markdown-it.** Cleanest model, but rewrites
   parser, composer and template assumptions. Rejected: far larger than needed.

Delivery: one design, three stages (user decision).

---

## Stage 1 — File-aware tree and include

### Tree

- `ASTNode` text nodes and `ComponentBlock` gain `sourceFile: string` (absolute
  path). `sourceLine` stays the 1-based line **within that file**.
- `ParsedDocument` gains `rootFile?: string` (absolute; absent for string input),
  `files: string[]` (every file in the document, absolute, in first-include
  order, root first) and `findings: Finding[]` (parse-time warnings).
- `parseDocument(path)` resolves includes. `parseMarkdownString(content)` keeps
  working for single-file input; an include in string input is an error
  ("include requires a document file").

### Include syntax

- Leaf directive: `::include[chapter.md]` with optional attrs
  `{shift=1 audience=internal draft}` (the last two take effect in stage 2).
- Obsidian forms, recognised only when the line is a paragraph of its own
  (blank line or start/end of container before and after):
  - `![[chapter]]` or `![[chapter.md]]` (`.md` appended when there is no extension)
  - `![alt](chapter.md)` — Markdown image syntax whose target ends in `.md`.
  Embeds of other file types keep their image meaning. Inside fenced code they
  are text.
- All three produce the same tree.
- Including the same file twice (by resolved path) is allowed and gives a
  **warning** naming both include sites (user decision). Both copies render.
  For links, the **first** occurrence is the target: `[x](chapter.md#id)` jumps to
  the first copy; the second copy's headings get their own labels but are not
  link targets. `files` lists each file once.

### Include behaviour

- Paths resolve relative to the **including** file's directory.
- The include becomes a reserved, transparent container: a `ComponentBlock` named
  `include` whose `children` are the included file's nodes and whose `params`
  carry `shift` / `audience` / `draft`. Composer, lint and diagram walker treat
  `include` like a group: render/visit children, nothing else. `include` joins
  `raw` as a reserved name; templates cannot define a component called `include`.
- The included file's frontmatter is stripped and ignored; one warning finding
  at the include's `file:line` ("frontmatter of chapter.md ignored").
- `shift=N` (integer, may be negative) adds N to every ATX heading level in the
  included content, clamped to 1…6; nested shifts add up. Headings inside fenced
  code are untouched. Setext headings (`===`/`---` underlines) are not shifted;
  lint warns when an included file with `shift` contains one.
- Images: a relative image path in an included file `F` is rebased by the
  relative directory of `F` from the root file, then resolved against `--assets`
  exactly as today. Files next to the root file: no change. `appendix/a.md`
  referencing `img/x.png` resolves `appendix/img/x.png`.
- Errors (thrown from the parser as a typed `DocumentError { file, line, message }`
  and turned into findings by `lint` and `render`, never a stack trace):
  - missing file: `include: chapter.md not found (from index.md:12)`
  - cycle: `include cycle: index.md → a.md → b.md → a.md`
  - depth > 10: `include depth exceeds 10 (index.md → … → k.md)`

### HTML comments

- `<!-- … -->` is removed before parsing, block or inline, single- or multi-line,
  in every file. Removed text is replaced by the same number of newlines, so line
  numbers stay true. Not removed inside fenced code blocks, inline code spans or
  `raw` bodies.
- Removing a comment must not change paragraph structure: a comment inside a
  paragraph that spans lines must not leave a blank line behind. The builder may
  keep line numbers true by a line-offset map instead of inserted newlines.
  *(Builder-check call.)*
- This is a behaviour change: today a comment renders as visible text.

### Findings carry the file

- `Finding` gains `file?: string`, the path relative to the root file's directory
  (`chapters/04.md`). Contracts stay `schemaVersion: "1"` (additive field).
- `SourceMapEntry` gains `sourceFile`; `mapErrors` fills `file`, so a LaTeX error
  in an included file is reported at that file's line.
- Text output prints `[error] component chapters/04.md:14: message`.
- `RenderContract` gains `warnings?: Finding[]` (parse-time warnings now; profile
  warnings in stage 2). Text mode prints them to stderr; the PDF is produced.

### Acceptance

1. `index.md` with three includes renders three chapters in order; TOC has all headings.
2. `shift=1` turns the included `# Title` into a subsection.
3. Missing file, cycle and depth each give one finding naming the files.
4. A LaTeX error caused inside an included file is reported at that file and line.
5. `![[chapter]]`, `![](chapter.md)` and `::include[chapter.md]` give identical trees.
6. `<!-- note -->` (block, inline, multi-line) never appears in output; a comment
   inside a fenced code block does.
7. An included file's frontmatter yields one warning and is not rendered.

---

## Stage 2 — Visibility profiles

### Selecting the profile

- `profile`: `--profile client|internal` on `render` and `lint`, else frontmatter
  `profile:`, else **`client`**. The flag wins over frontmatter. Other values are
  an error.
- `includeDrafts`: `--include-drafts` flag, else frontmatter `drafts: "true"`,
  else false.
- **Render and lint always state the effective profile and where it came from**
  (user requirement: rendering an internal version must be visible):
  - text mode prints one line before anything else, to stderr, e.g.
    `Profile: internal (frontmatter) · drafts: included (--include-drafts)` or
    `Profile: client (default) · drafts: hidden`;
  - `RenderContract` and `LintContract` gain `profile: { name, source, includeDrafts,
    draftsSource }` with `source` one of `flag | frontmatter | default`;
  - the line is printed on success and on failure alike.

### Marking content

- `:::internal … :::` — reserved transparent container, audience internal.
- `:::draft{note="…"} … :::` — reserved transparent container, status draft
  (`note` is for the author; when drafts are rendered in `internal`, it appears
  as a todo-style marker and in the todo summary).
- Any container or leaf directive accepts the engine attributes
  `audience=internal|client|all` (default `all`) and the valueless flag `draft`
  (`draft` / `draft=true`; absent means final), e.g.
  `:::callout{title="Budget" audience=internal}` or `:::callout{draft}`.
  *(User decision: `draft` rather than `status=draft|final`, so that `status`
  stays free for component params.)*
  The same attributes work on **inline** directives (`:badge[Secret]{audience=internal}`):
  the engine drops a hidden inline directive before dispatch. *(Builder-check
  call: otherwise zod would silently drop the attribute and the content would
  leak.)*
  The engine consumes and removes them before the component sees its params.
  A component registration's `defaults` may set them too (an alias such as
  `private: { extends: base.callout, defaults: { audience: internal } }`); the
  directive's own attributes win over the defaults, and `druck doctor` reports an
  invalid `audience` value in defaults.
  They are reserved names: `druck doctor` reports an error for a component whose
  schema declares a param named `audience` or `draft`.
- `:todo[text]{who=name}` — inline, always internal. Inline Markdown inside works
  (`:todo[check **this**]`). The leaf (`::todo[text]`) and container
  (`:::todo … :::`) forms are internal too.
- `internal`, `draft` join `raw`/`include` as reserved names. `todo` and
  `todo-summary` are base components (templates restyle them), but the engine
  decides their visibility. A directive counts as a todo by the resolved
  component's identity (`meta.name`), so a template's own `todo` and any alias of
  it are todos too.
- Directive lines inside fenced code (backtick or tilde fences) are literal text:
  a `:::` there neither opens nor closes a container.

### Filtering

A node is hidden when it, or any ancestor, matches:

| Rule | hidden when |
|---|---|
| `audience=internal` (incl. `:::internal`) | profile is `client` |
| `audience=client` | profile is `internal` |
| `draft` (incl. `:::draft`) | `includeDrafts` is false |

- Applied to the tree after parsing, before diagram pre-rendering and rendering.
  Hidden content never reaches LaTeX: no text, no labels, no TOC entries.
  Component preambles are unchanged (every component's preamble is emitted, as
  today). *(Builder-check call.)*
- Includes are always resolved, hidden or not: a missing or cyclic include is an
  error in every profile, and lint checks hidden content too. *(Builder-check call.)*
- Includes with `audience` / `draft` hide the whole included file.
- Todos in the `client` profile, in any form and under any alias: the engine drops
  them before component dispatch (not left to the template's `todo` component).

### Internal extras (profile `internal` only)

- Base `todo` component: an inline coloured box "TODO (who): text" using colour
  token `todo` (new, base default); also writes an entry for the summary. Hook
  macro `\druckTodoBox{who}{text}` (`\druckTodo` is the colour-token macro).
- Base `::todo-summary` leaf: list of all **rendered** todos with `who` and page
  number (todos inside hidden drafts are not listed),
  built like `findings-summary` (`\addcontentsline` into a `.tdo` list,
  `\@starttoc{tdo}`); renders nothing in `client`. Title localised via a macro
  `\druckTodoSummaryTitle` (default "Open items").
- Frontmatter `watermark: "DRAFT"`: base `document` shell adds the text on every
  page via `\AddToHook{shipout/background}` (no new package). Style hook:
  `\druckWatermarkMark{text}` macro templates may `\renewcommand`; colour token
  `watermark` (base default light grey; its colour-token macro keeps the name
  `\druckWatermark`). Ignored in `client`.

### Components see the profile

- `RenderCtx` gains `profile: "client" | "internal"` and `includeDrafts: boolean`
  (e.g. a template prints "Internal" in the running header).

### Lint gate and render warnings

Checks (each finding carries `file:line`):

- any todo (inline, leaf or container, aliases included) anywhere in the source —
  including inside hidden containers — while the profile is `client`;
- any draft content while the profile is `client` and `includeDrafts` is true.

`druck lint`: these are **errors**. `--allow-todos` turns the todo check off.

**Lint exit status (user decision):** `druck lint` fails (non-zero exit,
`ok: false`) only on **errors**. Warnings are printed and listed in the contract
but do not fail. `--strict` makes warnings fail as well. This changes today's
behaviour, where any finding fails lint. `druck render`: the same checks are **warnings**; the PDF is
produced (user decision).

Because `client` is the default, `druck lint` on a work-in-progress document
fails until its todos are resolved; authors set `profile: internal` in
frontmatter while writing and run `druck lint --profile client` before delivery.
Other lint checks (unknown components, params) cover all content regardless of
profile.

### Acceptance

1. A document with one `:todo`, one `:::internal`, one `:::draft` renders four
   PDFs (internal/client × with/without drafts) whose extracted text matches the
   visibility table.
2. `lint --profile client` exits non-zero with a finding at the `:todo` line;
   with `--allow-todos` it exits zero. `render --profile client` produces the PDF
   and reports the todo as a warning.
3. A heading inside `:::draft` is absent from the TOC when drafts are hidden.
4. With no flag and no frontmatter, `:::internal` content is absent (default client).
5. A test component sees `ctx.profile` and `ctx.includeDrafts`.
6. `::todo-summary` lists todos with page numbers in `internal`, nothing in `client`.
7. `audience=internal` on an `include` hides the whole file in `client`.
8. `render` and `lint` print the profile line in text mode and carry `profile`
   (with its source) in the JSON contract, for each of flag / frontmatter / default.

---

## Stage 3 — Heading ids, links, section references

Heading numbers are generated by LaTeX; Markdown headings carry no numbers.

### Heading ids

- Explicit: a trailing `{#id}` on a heading (`## Volumes {#volumes}`) sets the id
  and is removed from the rendered text.
- Otherwise a GitHub-compatible slug of the heading's plain text: lower-case;
  drop every character that is not a Unicode letter, digit, space, `-` or `_`;
  spaces to `-`. Duplicates within one file get `-1`, `-2`, … in order.
  `## Mengengerüst` → `mengengerüst`.
- Ids are scoped per file. The **heading index** maps (file, id) to an opaque
  ASCII LaTeX label (`sec:<n>`), and each file to its first heading.
- The index is built after profile filtering: headings in hidden content are not
  link targets.
- `BlockElement` `heading` gains `id?: string` (the LaTeX label). Base
  `block:heading` emits `\section{…}\label{<id>}`. A template that overrides
  `block:heading` must emit the label itself; `druck doctor` warns when such an
  override's source never reads `element.id`.

### Links

| Markdown | PDF |
|---|---|
| `[text](chapter.md)` (file in the document) | `\hyperref[<first heading>]{text}` |
| `[text](chapter.md#id)` | `\hyperref[<label>]{text}` |
| `[text](#id)` | same-file heading |
| `.md` link to a file not in the document | `text` only + lint warning "link to file not included" |
| unknown anchor | `text` only + lint warning "unknown anchor" |
| URL with a scheme, other relative links | `\href` as today |

- `.md` paths resolve relative to the linking file. The emitter knows the current
  file through `EmitOpts.sourceFile` and the heading index.
- Frontmatter `xref-page: "true"` appends a page reference after internal links:
  `text (\druckPageRefText~\pageref{label})` → "chapter 4 (p. 13)". The engine
  core defines `\druckPageRefText` as `p.`; templates `\renewcommand` it.

### Section references

- `ref`'s `kind` gains `section`; new param `show: number|title` (default
  `number`). `:ref[volumes]{kind=section}` → `\ref{<label>}` ("4.2");
  `{… show=title}` → `\nameref{<label>}` ("Volumes"). Target is `id` (current
  file) or `file.md#id` / `file.md`.
- `RenderCtx` gains `resolveSection(target: string): string | undefined`
  (resolves relative to the file being rendered) and `directiveContent?: string`
  (the raw, unescaped `[content]` of the inline directive being rendered), so
  `ref` can resolve the target without unescaping LaTeX.
- Unresolved target: renders the target text, lint warning.

### Acceptance

1. Two included files: A links to `b.md` and `b.md#detail`; both are working
   internal links in the PDF.
2. With `xref-page: "true"` the page number follows the link text.
3. A link to a non-included `.md` renders as plain text plus one lint warning.
4. `## Mengengerüst` gets id `mengengerüst`; `## Volumes {#volumes}` gets
   `volumes` and renders "Volumes".
5. `:ref[volumes]{kind=section}` prints the section number; `show=title` the title.
6. A single-file document's `[x](#some-heading)` becomes a working link.

---

## Breaking changes (for the release notes)

- `druck lint` no longer fails on warnings alone; pass `--strict` for the old
  behaviour.
- HTML comments are removed instead of rendered as text.
- `include`, `internal`, `draft` are reserved directive names; templates cannot
  define components with those names.
- `audience` and `draft` are engine attributes on every directive; a component
  param with either name no longer reaches the component (`doctor` errors).
- Default profile is `client`: `:todo`, `:::internal`, `audience=internal` and
  drafts are hidden unless requested; `druck lint` fails on open todos by default.
- `RenderCtx` gains required `profile`, `includeDrafts`, `resolveSection` (code
  that builds its own `RenderCtx` must add them).
- `.md` links that resolve to included files become internal links; others
  render as plain text instead of a dead `\href`.
- A trailing `{#id}` on a heading is consumed as the heading id.
- Templates overriding `block:heading` must emit `\label{element.id}` for links
  to land.

## Left to the builder

- Exact markdown-it integration for heading ids (core rule vs. pre-scan), as long
  as the index and the renderer agree on slugs and duplicates.
- Visual design of the base `todo` box and watermark within the stated hooks.
- Internal structure of the passes (one module per pass is expected:
  `parse/include.ts`, `parse/visibility.ts`, `latex/heading-index.ts`).
