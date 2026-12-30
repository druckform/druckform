# Authoring guide

This guide covers everything you need to write and style druckform documents.

## Document format

A druckform document is a standard Markdown file (`.md`) with component **directives**, a syntax with three forms distinguished by colon count:

- **inline** `:name[content]{attrs}`: mid-sentence, must emit inline LaTeX
- **leaf** `::name[content]{attrs}`: single line, no nested body
- **container** `:::name{attrs}` … `:::`: a fenced block that can contain further Markdown/components

```markdown
# Document Title

Regular Markdown: **bold**, *italic*, `code`, > blockquotes, lists, tables.

:::component-name{param="value"}
Children content — also Markdown.
:::
```

See [Directive components](#directive-components) below for the full syntax and attribute model. Save the file as `document.md` and render it:

```bash
druck render document.md      # writes document.pdf next to it
```

The document gets the template `base` unless its frontmatter names another one (`template: report`). Images are looked up in the document's folder; `--assets <folder>` names another one. For your own template and style, set up a [project](#projects).

## Multi-file documents

A document can be split across several Markdown files. The root file (the one you render) carries the frontmatter and pulls the others in with `::include`:

```markdown
---
title: Handbook
---

::include[01-intro.md]

::include[chapters/body.md]{shift=1}
```

The same include can be written as an Obsidian embed, on a line of its own between blank lines:

```markdown
![[01-intro]]

![](chapters/body.md)
```

`![[name]]` adds `.md` when the name has no extension. An embed is an include only when it is the only thing on its line.

Rules:
- Paths are relative to the file that contains the include, not to the root.
- `shift=N` adds N to every heading level of the included file (clamped to 1..6) and stacks through nested includes. Only `#` headings shift; setext headings (underlined) cannot, and produce a warning.
- Only the root file's frontmatter is used. Frontmatter in an included file is ignored, with a warning.
- Including the same file twice works but produces a warning.
- Include cycles and nesting deeper than 10 levels are errors, as is a missing file.
- `include` is a reserved directive name; it cannot be a component name.
- HTML comments (`<!-- ... -->`) are removed before rendering, in every file. They are kept inside fenced code, inline code and `:::raw` bodies.

These stay plain text and are not includes: `![[name|alias]]`, `![[name#heading]]`, an embed sharing a line with other text, and an embed inside a fenced code block.

Findings carry the file they came from, relative to the root file's directory, and print as `component file:line`, for example `document chapters/body.md:12`. In `--json` output the finding has a `file` field, and parse-time warnings appear in the render contract's `warnings` array.

`druck lint` exits non-zero only for findings with severity `error`. Pass `--strict` to make warnings fail as well.

## Heading ids, links and section references

Every heading has an id, so other places in the document (or other files) can link to it.

- An explicit id is a trailing `{#id}`: `## Open points {#open}`. It is removed from the heading text.
- Without one, the id is a GitHub-style slug of the text: lower-cased, everything except Unicode letters, digits, spaces, `-` and `_` dropped, spaces turned into `-`. `## Open Points (v2)` becomes `open-points-v2`. A repeated slug in the same file gets `-1`, `-2`.
- Ids are per file. The same id in two files is fine.
- Headings in content hidden by the profile (`:::internal` and so on) are not link targets. If a file is included twice, links go to the first visible copy. A repeated explicit `{#id}` in one file produces a warning and the repeat is not a target.

### Links

Paths are relative to the file that contains the link.

| Markdown | Result |
|----------|--------|
| `[text](chapter.md)` | internal link to the first heading of that file |
| `[text](chapter.md#id)` | internal link to that heading |
| `[text](#id)` | internal link to a heading in the same file |
| `[text](chapter.md#Open%20Points)` | anchor written as the heading's text (Obsidian style); an exact id wins over a text match |
| `[text](https://example.com)`, `mailto:` and other relative links | external link, as before |

An internal link that cannot be resolved is rendered as plain text and produces a warning. Obsidian wiki-links (`[[file#heading]]`) are not supported, only Markdown links.

Set `xref-page: "true"` in the frontmatter to add ` (p. N)` after every internal link. The prefix is the LaTeX macro `\druckPageRefText` (default `p.`); templates can `\renewcommand` it, for example for another language.

### Section references

`:ref[target]{kind=section}` prints the section number of a heading; `show=title` prints its title instead. The target is `id`, `file.md#id` or `file.md` (the file's first heading), relative to the current file.

A section reference to a level-4 or deeper heading (`\paragraph`, unnumbered in the base article class) prints a number that is not shown in the document; use `show=title` there.

```markdown
See section :ref[open]{kind=section} (:ref[open]{kind=section show=title}).
```

An unresolved reference renders the target text and produces a warning.

### Link warnings

These show up in `druck lint` and on render; lint fails on them only with `--strict`.

- `link to file not included: <target>`
- `unknown anchor: <target>`
- `link target <file> is hidden in profile <profile>`
- `no heading to link to in <file>`
- `unresolved section reference: <target>`
- `duplicate heading id '<id>'`

## Visibility profiles, drafts and todos

One source can produce a client version and an internal version. A document renders in one of two **profiles**:

- `client` (the default): internal content, todos and drafts are removed.
- `internal`: internal content and todos are shown; client-only content is removed.

Choose the profile with `--profile client|internal` on `druck render` and `druck lint`, or with `profile:` in the frontmatter. The flag wins over frontmatter, frontmatter wins over the default. An invalid frontmatter value is an error. Drafts are controlled separately: `--include-drafts`, else frontmatter `drafts: "true"`, else hidden. Frontmatter `drafts` includes drafts only for exactly `"true"`; any other value (`yes`, `1`, `"false"`) keeps them hidden.

Render and lint print the effective profile first, on stderr, so an internal render is never mistaken for a client one:

```
Profile: internal (frontmatter) · drafts: included (--include-drafts)
Profile: client (default) · drafts: hidden
```

With `--json`, the contract carries `profile: { name, source, includeDrafts, draftsSource }`, where each source is `flag`, `frontmatter` or `default`.

### Marking content

````markdown
:::internal
Only in the internal profile.
:::

:::draft{note="Check the figures"}
Hidden unless drafts are included. The note is for the author.
:::

:::callout{title="Budget" audience=internal}
Any directive can carry an audience.
:::

:::callout{draft}
Or be marked as a draft.
:::

::include[appendix.md]{audience=internal}
````

- `:::internal` and `:::draft{note="..."}` are reserved containers.
- `audience=internal|client|all` and the valueless flag `draft` work on every directive: block, leaf, include and inline (`:badge[Secret]{audience=internal}`). An invalid `audience` value is an error in `render` and `lint`.
- On `::include`, the attributes hide the whole included file.
- Nesting applies: content inside a hidden node is hidden too.
- `internal`, `draft`, `raw` and `include` are reserved directive names. `audience` and `draft` are reserved parameter names; the engine removes them before a component sees its params, and `druck doctor` reports a component that declares one.
- A template alias may set them in its `defaults`, e.g. `private: { extends: base.callout, defaults: { variant: info, audience: internal } }` makes every `:::private` internal. An attribute on the directive itself wins over the default. An invalid `audience` in defaults is an error in `render` and `lint` (and `druck doctor`).
- Directive lines inside fenced code are literal text: a `:::` or `::name` line in a code block neither opens nor closes a directive, so code samples can show directive syntax. A code fence left open at the end of a file keeps every directive after it literal, so `render` warns and `lint` fails with `unclosed code fence (opened at line N)`.

| Rule | Hidden when |
|---|---|
| `audience=internal`, `:::internal` | profile is `client` |
| `audience=client` | profile is `internal` |
| `draft`, `:::draft` | drafts are not included |

Hidden content is removed before diagrams and LaTeX: it leaves no text, no diagram work and no table-of-contents entry. Includes are always resolved, so a missing or cyclic include is an error in every profile, and `druck lint` checks hidden content too.

### Todos

`:todo[text]{who=name}` is an inline open item. It renders as a coloured box in the `internal` profile and is dropped by the engine in `client`. The leaf (`::todo[text]`) and container (`:::todo` … `:::`) forms behave the same, and so does a template's own `todo` or any alias of it (`task: { extends: base.todo }`). `::todo-summary` lists the rendered todos with page numbers in `internal` and renders nothing in `client`. Todos in headings work. With drafts included in an internal render, a draft's `note` appears as a todo marker with who `draft` (`TODO (draft): ...`) and in the summary.

The summary title defaults to "Open items"; localise it with `\renewcommand{\druckTodoSummaryTitle}{Offene Punkte}` in a preamble. The box is styled by the `todo` colour token and the `\druckTodoBox{who}{text}` hook.

### Delivery gate

In the `client` profile:

- `druck lint` reports any todo (inline, leaf, container or an alias) as an error, even inside hidden content. `--allow-todos` turns this check off.
- Draft content with drafts included is also a lint error.
- `druck render` reports the same findings as warnings and still writes the PDF.

`druck lint` fails only on errors; add `--strict` to fail on warnings. Because `client` is the default, a work-in-progress document fails lint until its todos are resolved. Set `profile: internal` in the frontmatter while writing, and run `druck lint --profile client` before delivery.

### Watermark

`watermark: "DRAFT"` in the frontmatter puts that text diagonally on every page of an internal render. It is ignored in `client`. The base document shell provides it, in the `watermark` colour token (light grey by default). A template with its own `document` shell must add the watermark itself. To restyle it, `\renewcommand{\druckWatermarkMark}[1]{...}`.

## Component syntax

Container components are invoked with a `:::name{attrs}` opening fence, optional children, and a `:::` closing fence:

```markdown
:::infobox{title="Key Finding"}
The body of the info box supports **Markdown** and nested components.
:::
```

**Parameter rules:**
- Attributes live in `{...}`: `key="value"` (quoted), `key=value` (bare, no spaces), plus the shorthands `#id` and `.class`. See [Directive components](#directive-components).
- Required params: the CLI will report an error if missing.
- Optional params with defaults: omitting them uses the default from the template.

**Nesting:** components can be nested to any depth:

```markdown
:::infobox{title="Outer"}
Outer body.
:::infobox{title="Inner"}
Inner body.
:::
:::
```

A container fence may also use more than three colons. A closing line needs at least as many colons as its opener, so a longer outer fence makes the nesting visible (the remark-directive and Obsidian style):

```markdown
::::landscape
:::figure{caption="Architecture"}
![](diagram.pdf)
:::
::::
```

A container still open at the end of its file is a warning in `druck render` and an error in `druck lint`. A closing line with no open container stays as text and is a warning.

To discover all components available for a template, run:

```bash
druck components --template base --json
druck components --template base --use consulting --json   # with the components of a kit
```

## Directive components

druckform components are invoked with **generic directives**, a Markdown convention with three forms, distinguished by how many colons open them:

| Form | Syntax | Use for |
|------|--------|---------|
| inline | `:name[content]{attrs}` | mid-sentence content (e.g. a badge); must emit inline LaTeX |
| leaf | `::name[content]{attrs}` | a single line, attributes-only, no nested body |
| container | `:::name{attrs}` … `:::` | a fenced block that can contain further Markdown/components; the fence may be longer (`::::name` … `::::`) |

A component declares which form it is via `meta.form: "inline" | "leaf" | "container"` (default `"container"` when omitted).

**Attribute model**: the `{...}` block accepts, space-separated:
- `#id`: sets an id; if given more than once, the **last one wins**.
- `.class`: adds a class; repeated `.class` tokens **combine** (space-joined).
- `key="value"` / `key='value'` / `key=value` (bare, no whitespace): an attribute; a bare `key` with no `=` is shorthand for `key="true"`.

```markdown
:::infobox{#note .highlight accent="warning"}
Shown with an id, a class, and a param.
:::
```

**Inline firing rule:** an inline directive only fires when `:` is immediately followed by a letter-initial name (`[A-Za-z][\w-]*`) *and* at least one of `[content]` / `{attrs}` follows immediately after the name. This is what keeps ordinary prose colons (`10:30`, `localhost:8080`) untouched: a bare `:word` with no bracket/brace never fires. To write a literal colon immediately before what would otherwise look like a directive name, escape it as `\:` (standard Markdown backslash-escaping: `:` is an escapable punctuation character, so the escaped colon is consumed as literal text and never reaches the directive rule). An inline/leaf/container name that isn't a registered component is an error (unregistered names do not silently pass through).

## Directive components: the `raw` escape hatch

`raw` is a reserved directive name that emits its body **verbatim** (unescaped) into the LaTeX output, for the rare case where you need LaTeX the component model can't express:

```markdown
:::raw{format=latex}
\clearpage
:::
```

It also works as a leaf or inline form: `::raw[...]{format=latex}`, `:raw[...]{format=latex}`. Only `format=latex` emits anything through druckform's LaTeX pipeline; `format=html` is reserved for a future Obsidian renderer and is silently skipped here.

## Portability

The directive syntax follows the CommonMark "generic directives" convention (the same one implemented by micromark/remark-directive), rather than a druckform-specific dialect. The intent is that the same `document.md` source can, in the future, also be opened and live-previewed by an Obsidian plugin implementing the same convention: that plugin is not part of druckform, but the document format is written to not preclude it.

## Built-in components

All of the components below ship in the **`base`** template, so every template that extends it (directly or transitively) has them. Run `druck components --template <name>` to see up-to-date parameter lists for your chosen template.

### `callout`

A variant-styled, titled box. Container form.

```markdown
:::callout{variant="warn" title="Heads up"}
Body
:::
```

| Param | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `title` | string | yes | none | Title shown in the header |
| `variant` | `info` \| `tip` \| `warn` \| `danger` | no | `info` | Visual style variant, each mapped to its own colour token |
| `accent` | token | no | (variant's token) | Style token name, overriding the variant's colour |

### `note` / `tip` / `warning` / `danger`

Friendly aliases for `callout` with the variant preset — `:::warning` is `callout` with `variant="warn"`, and so on (`note` → `info`, `tip` → `tip`, `danger` → `danger`). Same container form, still take `title` (required) and an optional `accent` override. The preset is only a *default*: the alias still exposes `variant`, and an explicit `variant` on the block wins over the preset — `:::note{variant="danger"}` really does render as a danger callout.

```markdown
:::warning{title="Heads up"}
Body
:::
```

### `infobox`

Back-compat alias of `callout` with `variant="info"`, kept for documents written before `callout` existed.

```markdown
:::infobox{title="Key Finding"}
Body text. **Markdown** is supported. Nested components are allowed.
:::
```

### `figure`

A captioned, numbered figure wrapping any block content (e.g. an image). Container form. Emits `\label{fig:<id>}` when `id` is given, so it can be targeted by `:ref`.

Figures (and captioned charts) float: LaTeX places them at the top of a page or on the next page where they fit. They never move past the next level-1 heading (`#`), so a figure stays within its section.

```markdown
:::figure{caption="System overview" id="arch"}
![](diagram.png)
:::
```

| Param | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `caption` | string | yes | none | Figure caption |
| `id` | string | no | none | Anchor id; referenced as `:ref[<id>]` |

### `ref`

Inline cross-reference to the id of a figure, a table, a heading or another component that writes a label.

```markdown
See :ref[arch] for the layout.
```

The bracketed content is the target id. `kind` says what it belongs to; without it, `ref` looks for a figure (`\ref{fig:arch}`). `kind=tab` refers to a captioned table (`:ref[shortlist]{kind=tab}`, see [Tables](#tables)). `kind=section` references a heading instead; see [Heading ids, links and section references](#heading-ids-links-and-section-references).

Other components can add kinds. `finding` of the consulting kit adds `finding`: `:ref[F-01]{kind=finding}`. `druck components --json` shows a component's kind as `ref`. A kind that no active component has is an error that lists the valid ones.

### `list-of-figures` / `list-of-tables`

Insert a list of figures or a list of tables (every figure or table that has a caption, in document order). Leaf form, no params.

```markdown
::list-of-figures

::list-of-tables
```

Place them after the title block or the table of contents. The headings are in the document language (see [Document language](#document-language-and-numbering)).

### `pagebreak`

Forces a page break. Leaf form, no params.

```markdown
::pagebreak
```

### `landscape`

Container. Rotates the enclosed content onto landscape pages, for wide tables or diagrams.

```markdown
:::landscape
A wide table or diagram.
:::
```

- Each block starts and ends on a new page. The content can run over several landscape pages.
- Viewers and printers turn the page (the PDF carries a `/Rotate` flag). Headers and footers stay in their portrait position.
- Images, diagrams and tables size to the landscape page automatically.
- `:::landscape` must be at top level. Nesting it inside another component is an error in `druck lint` and stops `druck render` with that error. The transparent `internal` and `draft` containers are the exception.

### `pullquote`

Emphasised quotation, optionally attributed. Container form.

```markdown
:::pullquote{attribution="Ada Lovelace"}
The Analytical Engine weaves algebraic patterns.
:::
```

| Param | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `attribution` | string | no | `""` | Text shown after the quote |
| `accent` | token | no | `accent` | Style token name for the accent rule |

### `deflist`

A definition list of term/definition pairs. Leaf form — it is **not** a container; it does not take Markdown children.

```markdown
::deflist{pairs="Token=A named style value; Template=A named set of components"}
```

| Param | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `pairs` | string | yes | none | `;`-separated `Term=Definition` pairs |

### `metadata`

A two-column key/value block for document metadata. Leaf form.

```markdown
::metadata{pairs="Client=Acme GmbH; Date=2026-08-17; Status=Draft"}
```

| Param | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `pairs` | string | yes | none | `;`-separated `Key=Value` pairs |

### `badge`

An inline coloured label, e.g. a status marker.

```markdown
Status: :badge[DRAFT]
```

| Param | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `accent` | token | no | `accent` | Style token name for the label colour |

### `footnote`

An inline footnote; the bracketed content becomes the note text.

```markdown
The figure is provisional:footnote[Measured on 2026-08-17.].
```

No `{...}` params.

## Kits

A kit is a package of additional components. `use:` in the frontmatter adds it to the document, with any template:

```markdown
---
template: report
use: [consulting]
---

:::finding{severity="high" id="F-01" title="Secrets recoverable from CI logs"}
Credentials are recoverable by anyone with read access.
:::
```

`druck kit list` shows the available kits, `druck kit list --json` also their components. Today that is one, which comes with druckform:

| Kit | Short name | Components |
|-----|------------|------------|
| `@druckform/consulting-kit` | `consulting` | `finding`, `impact`, `evidence`, `recommendation`, `findings-summary`, `exec-summary`, `appendix` |

Other kits are installed with `druck kit add` and kept current with `druck kit outdated` and `druck kit update`; see the [README](../README.md#installing-kits). A kit you installed for yourself (`druck kit add -g …`) can be used in a project with `druck kit add user:<name>`.

- `use:` takes a name or a list of names, short (`consulting`) or full. Put a full name in quotes, because YAML doesn't allow a plain value to start with `@`: `use: ["@druckform/consulting-kit"]`.
- `use` is a reserved frontmatter key in every template. Don't use it for a field of your own; a template that declares one is an error.
- Only the `use:` of the main document counts. In an included file it is ignored, like all frontmatter there.
- A component of a kit that the document doesn't use is an error, and the message says what to add.
- Commands without a document take `--use consulting` instead: `druck components`, `druck doctor` and `druck preview-component`. Separate several kits with commas. `--use` has no prefixes.

### Prefixes

Two kits can have a component of the same name. Then druckform asks for a prefix. You can also choose one to make clear where a component comes from:

```markdown
---
template: report
use:
  - { kit: consulting, prefix: audit }
---

:::audit-finding{severity="high" id="F-01" title="Secrets recoverable from CI logs"}
:::audit-impact
Credentials are recoverable by anyone with read access.
:::
:::

See :ref[F-01]{kind=audit-finding}.
```

The prefix applies to every component of that kit, also to nested ones, and to its `:ref` kinds. The names without prefix don't exist then. The same kit with two prefixes is an error.

### Instead of `template: consulting`

The kit's components used to be the template `consulting`. `template: consulting` still works, but is deprecated and gives a warning. Write this instead; the document looks the same:

```yaml
template: base
use: [consulting]
```

## Components of the `consulting` kit

Components for audit and assessment findings. They need `use: [consulting]` in the frontmatter.

### `finding`

An audit finding: severity, an author-assigned id, a title, and a nested body (typically `impact`/`evidence`/`recommendation`). Container form.

```markdown
:::finding{severity="high" id="F-01" title="Secrets recoverable from CI logs"}
:::impact
Credentials are recoverable by anyone with read access.
:::
:::
```

| Param | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `severity` | `critical` \| `high` \| `medium` \| `low` | yes | none | Severity, each mapped to its own colour token (`severityCritical`/`severityHigh`/`severityMedium`/`severityLow`) |
| `id` | string | yes | none | Author-assigned identity, e.g. `F-01`. Findings keep the id the author assigns — inserting or removing a finding never renumbers the others, unlike a LaTeX counter. Referenced as `:ref[F-01]{kind=finding}`; it renders the finding's id, not a page number |
| `title` | string | yes | none | Finding title |

The `impact`/`evidence`/`recommendation` sub-components below are meant to go inside a `:::finding` block, but nothing enforces that — each also renders standalone.

### `impact` / `evidence` / `recommendation`

The consequence, the evidence, and the remediation for a finding. Container form, no params; each renders its own labelled paragraph.

```markdown
:::impact
Credentials are recoverable by anyone with read access.
:::
```

```markdown
:::evidence
- `.github/workflows/deploy.yml:42` echoes `$DEPLOY_TOKEN`
:::
```

```markdown
:::recommendation
Mask the variable in CI and rotate the token.
:::
```

### `findings-summary`

A generated index of every `finding` in the document, with page numbers. Leaf form, no params.

```markdown
::findings-summary
```

`::findings-summary` may be placed before or after the findings it lists — it reads them back from a LaTeX auxiliary file rather than document order (`\@starttoc`/`\addcontentsline`, the same plain-LaTeX machinery behind `\listoffigures`). That also means it follows LaTeX's auxiliary-file contract: a `.fnd` left over in your own build directory from a previous run can show stale titles until the next render — the same property the table of contents has. Tectonic reruns automatically when that file changes, so a normal `druck render` already resolves it.

Use exactly one `::findings-summary` per document. LaTeX reads the auxiliary file and truncates it in the same step, so a second one renders its heading with an empty list rather than reporting an error.

### `exec-summary`

A headed, full-width executive summary — body prose, not a boxed aside. Container form.

```markdown
:::exec-summary
The engagement identified three issues, one of them high severity.
:::
```

| Param | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `title` | string | no | `"Executive Summary"` | Heading text |
| `accent` | token | no | `accent` | Style token name for the rule under the heading |

### `appendix`

Switches subsequent headings to lettered appendix sections (`\appendix`). Leaf form, no params.

```markdown
::appendix
```

`\appendix` on its own emits no visible mark on the page, so `druck preview-component` cannot render it standalone (the same known limitation applies to `pagebreak`); it renders fine as part of a real document.

## Tables

A GFM table becomes a captioned, numbered, referenceable table when it is followed by an attribute line: a paragraph (blank line after the table) that consists only of one `{ ... }` block.

```markdown
| Rank | Product | Score |
|---|---|---|
| 1 | Alpha | 82.0 % |
| 2 | Beta | 74.5 % |

{caption="Shortlist after recalculation" #shortlist widths="1,5,2" .compact .numeric}
```

| Key | Effect |
|-----|--------|
| `caption="..."` | Caption above the table (numbered "Table N"). Inline Markdown and LaTeX special characters work; braces inside the quotes are fine. |
| `#id` | Label for `:ref[id]{kind=tab}`. Needs a caption to have a number; without one lint warns. |
| `widths="1,5,2"` | Relative column weights, one positive number per column. The second column above is five times as wide as the first. |
| `.compact` | Smaller font and tighter rows for this table. |
| `.numeric` | Right-aligns columns whose body cells are all numbers (`82,0 %`, `1.234`, `-5`, `268 T€`) and whose Markdown alignment is unset. An explicit `:---:`/`---:` always wins. |

Only the first such paragraph after a table is consumed, and it prints nothing. A `{ ... }` paragraph anywhere else is ordinary text. Reference the table with `:ref[shortlist]{kind=tab}`. A table without attributes renders as before.

`druck lint` and render report these problems. Errors: `widths` with the wrong number of values, and `widths` with non-positive numbers. Warnings: an `#id` without a caption, an unknown attribute key, and `:ref{kind=tab}` to an id that is not a table.

Frontmatter `table-numeric-align: "true"` applies `.numeric` to every table in the document.

### Long tables

Base tables break across pages. The header row repeats on every page, and the caption appears once, above the first page; the table is listed once in the list of tables. Widths, `.compact` and `.numeric` work as before. The space around a table is `\medskipamount`, and tables are no longer indented.

Inside a box (pull quote, figure, minipage) a table does not break across pages, and neither does a table that starts a list item (`- | A | B |`), so the bullet or number stays beside it; put a line of text before the table to let it break. A table directly after a heading moves to the next page together with the heading when its first rows do not fit. A footnote in a header cell repeats on every page, so avoid footnotes in header cells. A footnote in a body cell of a table that breaks across pages prints at the foot of the table's last page. To put a wide table on landscape pages, wrap it in [`:::landscape`](#landscape).

## Document language and numbering

Frontmatter `lang` sets the language of LaTeX's generated labels ("Table"/"Tabelle", "Contents"/"Inhaltsverzeichnis", hyphenation) through babel, with babel's shorthands switched off: characters such as `"`, `<`, `>` and `'` print as typed, never as language-specific shortcuts. Spanish captions read "Tabla" (not "Cuadro"). Supported: `en`, `de`, `fr`, `es`, `it`, `nl`. Without `lang` the document stays as it was (English labels). An unknown value is an error. A template that loads babel or polyglossia itself conflicts with `lang`; use one or the other.

Frontmatter `numberformat: comma` or `numberformat: point` sets the decimal separator for chart data and chart numbers (see [Charts](#charts)). Without it the language decides: `comma` for `de`, `fr`, `es`, `it` and `nl`, `point` for `en` and when `lang` is not set. Any other value is an error.

Frontmatter `figure-numbering: section` numbers figures and tables per level-1 section ("Figure 2.1", "Table 1.3"; "A.1" inside an `::appendix`). The default `global` numbers them 1, 2, 3 through the whole document. Any other value is an error.

```yaml
---
title: Report
lang: de
figure-numbering: section
---
```

## Frontmatter values, PDF metadata and the changelog

Frontmatter values arrive exactly as written: `version: 1.0` is `"1.0"`, `version: 1.10` is `"1.10"`, and an unquoted `date: 2026-12-11` stays `"2026-12-11"`. Quote a value to be sure of that. Only plain (unquoted) `true`/`True`/`TRUE` and `false`/`False`/`FALSE` become `"true"`/`"false"`. A plain empty value, `null`, `Null`, `NULL` or `~` means the key is absent. A quoted value is always kept verbatim, so `"true"` and `"null"` stay text.

A list of plain values is joined with `, ` (`keywords: [a, b]` reads as `a, b`). An empty list, a list containing maps or nested lists, and maps are not in that string value; they are available to components only through `ctx.frontmatterData` (see `docs/extending-druckform.md`).

### PDF metadata

Every render sets the PDF's document properties from the frontmatter, so viewers show the title instead of the file name:

| Frontmatter | PDF property |
|-------------|--------------|
| `title` | Title |
| `author` | Author |
| `subtitle` | Subject |
| `keywords` (text or list) | Keywords |
| `lang` (a supported code) | Language |

Only keys that are set are written. Special characters and umlauts arrive as typed. A template can override any of them with its own `\hypersetup{...}`, because the document's setting comes first.

### Changelog

Keep the version history in the frontmatter and place it with `::changelog`:

```markdown
---
title: Handbook
version: "1.2"
changelog:
  - version: "1.2"
    date: 2026-12-11
    change: Added the changelog section
    author: A. Hacker
  - version: "1.1"
    date: 2026-11-02
    change: First release
---

::changelog
```

Each entry has `version` and `change` (required) and optionally `date` and `author`. The table lists entries in the order written and has columns Version, Date, Change, and Author only when at least one entry has an author. Values are plain text, not Markdown; a multi-line `|` block becomes one line. A list of authors (`author: [A, B]`) is joined with `, `. The table has no caption, so it is not in the list of tables. It breaks across pages with the header repeated; inside a box (for example a pull quote) it stays on one page. Base callouts (`:::note` etc.) are not boxes in that sense, so a changelog inside a callout can still break.

Headings follow `lang` (`en` when unset):

| `lang` | Version | Date | Change | Author |
| --- | --- | --- | --- | --- |
| `en` | Version | Date | Change | Author |
| `de` | Version | Datum | Änderung | Autor |
| `fr` | Version | Date | Modification | Auteur |
| `es` | Versión | Fecha | Cambio | Autor |
| `it` | Versione | Data | Modifica | Autore |
| `nl` | Versie | Datum | Wijziging | Auteur |

Override single headings with the params `version`, `date`, `change` and `author`: `::changelog{change="Beschreibung"}`. Templates can restyle the table.

In YAML an unquoted ` #` starts a comment and silently cuts the text. Quote change texts that contain `#`, or write them as a `|` block. A change text containing `: ` (colon and space) must be quoted too, or YAML reads it as a nested map.

`druck lint` and render report these problems. Errors (render stops before LaTeX): `changelog` is not a list, an entry is not a map, an entry has no `version` or no `change` (or it is not text). Warnings: an unknown entry key, a `date` or `author` that is not text or a list of text, and `::changelog` used without any entries.

## Glossary

Define terms once in a YAML file and mark their uses in the text. The terms are listed, sorted, wherever you place `::glossary`.

Name the files in the frontmatter, as one path or a list (paths are relative to the document):

```yaml
glossary: glossary.yaml
# or
glossary: [glossary.yaml, project-terms.yaml]
```

Each file is a YAML map from headword to definition (read with the same rules as the frontmatter: scalars stay as written):

```yaml
API: Application programming interface, the contract between two systems.
SLA: Service level agreement.
```

Definitions are plain text. Headwords and definitions are trimmed and whitespace is collapsed. Headwords match exactly and case-sensitively. With several files, later files override earlier ones; each override is a warning.

### Marking terms

`:term[API]` looks up `API`. When the visible text differs from the headword, give the headword with `key`: `:term[interfaces]{key=API}`. The first use in the document is set in italics and is the target of the page reference; later uses are plain. "First" is decided in source order, not by page position. Inside a visible `::glossary`, every use links to the glossary entry. A term only links when the document has a `::glossary`; without one it is still marked up but is not a link. Only terms that are both used and defined appear in the glossary.

In a few places a term is never "first" and is not styled, because italics or a link would be wrong there. These plain contexts are heading text, table header cells, a table caption written on the table attribute line, link text (including anything nested inside a link), and the content of a `:todo` (it is copied into the open-items list, which cannot hold labels or links). A use in a plain context does not count as the first use. `:term` is not parsed in component attribute values such as a figure `caption` or a callout `title`; it stays literal text there.

### Placing the glossary

```markdown
## Glossary

::glossary
```

`::glossary` emits the list only; it writes no heading, so add your own. `::glossary{pages=true}` adds the page of each term's first use (omitted when the first use did not reach the output). Use one `::glossary`; if there are several, terms link to the first.

### Findings

`druck lint` and render report these. Errors (render stops before LaTeX), all from the `glossary` component:

- `glossary must be a file path or a list of file paths`
- `glossary file not found: <path>` or `glossary file cannot be read: <path>`
- `glossary file <path> is not valid YAML: <reason>`
- `glossary file <path> must map each term to its definition`
- `glossary term '<term>' in <path> must have a text definition`

Warnings:

- `glossary term '<term>' in <path> overrides <earlier path>`
- `term has an empty key` (from `term`)
- `term '<key>' has no glossary definition (used once)` or `(used N times)` (from `term`; the term renders as plain text)
- `::glossary is used but the frontmatter names no glossary files`
- `::glossary is used but no defined terms are used`
- `::glossary is used more than once; terms link to the first`

`glossary` is a reserved frontmatter key in every template.

## Cover page, title block and TOC

`base`'s `document` shell reads these optional `base` frontmatter fields (all strings; the parser coerces `toc: true` etc. to `"true"`):

```yaml
---
title: Q3 Review
subtitle: Regional performance
author: A. Hacker
date: 2026-08-17
cover: "true"
toc: "true"
---
```

- `title` — renders a centered title block; omit it and no title block is rendered at all.
- `subtitle`, `author`, `date` — each renders an extra line under the title, only if `title` is also set.
- `cover: "true"` — puts the title block on its own page (vertically centered, `\clearpage` after). Without it, the title block runs inline at the top of page one.
- `toc: "true"` — inserts `\tableofcontents` (and a page break) right after the title block.

## Diagrams

Embed Mermaid and PlantUML diagrams as fenced code blocks. They are pre-rendered to PDF automatically.

**Mermaid:**

````markdown
```mermaid
graph TD
  A[Start] --> B[Decision]
  B -->|yes| C[Accept]
  B -->|no| D[Reject]
```
````

**PlantUML:**

````markdown
```plantuml
@startuml
Alice -> Bob : Hello
Bob --> Alice : Hi
@enduml
```
````

Place `.puml` skin files next to your style file and reference them in it via `diagrams.plantuml.skinRef`.

## Code

Code is coloured by language: fenced blocks, files included with `::code`, and inline code spans. The colours come from the style, with a print-friendly fallback. Outside druckform (GitHub, Obsidian, an editor) the blocks read as normal fenced code.

### Fenced code

````markdown
```python {highlight="3,5-7"}
import os

password = os.environ["PW"]
...
```
````

The first word after the fence is the language, matched case-insensitively against names and aliases (`python`/`py`, `bash`/`sh`, `yaml`/`yml`, `javascript`/`js`, `typescript`/`ts`, `dockerfile`, `diff`, `json`, …). An optional `{…}` group after it holds attributes, in the same syntax as table attribute lines. Other viewers read only the first word.

| Attribute | Default | Meaning |
|---|---|---|
| `highlight` | none | Lines to mark: numbers and ranges, `3,5-7`, counted as printed |
| `numbers` | off; on with `highlight` | Line numbers in the margin (`numbers` or `numbers=false`) |
| `start` | `1` | Number of the first line, for an excerpt that does not start at line 1 |

- A marked line gets a light band across the block and a bold line number.
- No language, `text`, `plain` or `plaintext` print the block plain. An unknown language prints it plain too, with a lint warning.
- A group with no language (```` ``` {numbers} ````) is fine: the block is plain, with the attributes applied.
- Only a `{…}` group is read as attributes: Docusaurus' ```` ```js title="app.js" ```` is a `js` block, and an R Markdown or Quarto header such as ```` ```{r} ```` (a group with no language and keys that are not attributes) is a plain block.
- Long lines wrap with a small continuation mark, also when they have no spaces (URLs, base64). Tabs are kept, 4 wide. Blocks break across pages and work inside callouts and list items.
- `mermaid` and `plantuml` fences stay diagrams (see [Diagrams](#diagrams)).

### Code from a file

```markdown
::code{src="deploy/nginx.conf" lang=nginx lines="10-40" highlight="12,30-31"}
```

| Attribute | Default | Meaning |
|---|---|---|
| `src` | required | File path, relative to the file that contains the directive |
| `lang` | from the file name | Language; overrides the file name |
| `lines` | whole file | Range to show: `10-40`, `10-` (to the end) or `-20` |
| `highlight` | none | Lines to mark, in the file's own line numbers |
| `numbers` | on with `lines` or `highlight` | Line numbers in the margin |

- Line numbers are the file's: with `lines="10-40"` the first printed line is 10, and `highlight="12"` marks the file's line 12.
- The language comes from the extension (`.py`, `.ts`, `.yml`, `.json`, `.sh`, `.go`, `.rs`, …) or the name (`Dockerfile`, `Makefile`). `.txt` prints plain. When the name does not tell (`.conf`, no extension), the file prints plain with a lint warning: add `lang=`.
- The file is read as UTF-8; a BOM and Windows line endings are handled, and trailing empty lines are not printed.

### Inline code

```markdown
Run `kubectl get pods -A`{.sh} and check `replicas: 3`{.yaml}.
```

A `{.lang}` group directly after a code span (no space) names its language. The group does not print. Other viewers show it as text, as in Pandoc. In headings, table header cells, captions and the TOC the span stays plain.

### Colours

Style colour tokens, all optional:

| Token | Colours |
|---|---|
| `codeKeyword` | keywords |
| `codeString` | strings |
| `codeComment` | comments (always italic) |
| `codeNumber` | numbers and literals |
| `codeFunction` | function, class and title names |
| `codeType` | types and built-ins |
| `codeMeta` | preprocessor, decorators, YAML/INI keys |
| `codeVariable` | variables and attributes |
| `codeAdded`, `codeRemoved` | `+` and `-` lines in `diff` blocks |
| `codeHighlight` | the band of marked lines (fallback: `accent` at 12% on white, else light yellow) |

### Lint

`druck lint` checks code, and `render` stops before compiling on its errors. Each finding names the file and the line of the fence or directive.

- Errors: a `highlight` or `lines` value that does not parse (`'x' is not a list of line numbers and ranges (e.g. 3,5-7)`); a marked line outside the code (`highlight: line 9 is outside the code (lines 1-1)`); a range outside the file; a missing `src` or a file that cannot be read; `numbers` other than `true`/`false`; `start` below 1; an unknown attribute in a fence's group.
- Warnings: an unknown language (`unknown language 'klingon'; the code is printed without colours`); a file whose language cannot be told from its name, without `lang=`.

## Charts

`chart` draws bar, line, pie, scatter, radar, risk-matrix and waterfall charts from data in the document. LaTeX draws them (pgfplots), so they use the document's font and the style's colours. Outside druckform (Obsidian, GitHub, an editor) the data reads as a normal table.

The data comes from one of three places:

````markdown
:::chart{type=bar caption="Findings by severity" id=sev}
| Area     | High | Medium | Low |
|----------|------|--------|-----|
| Network  | 3    | 5      | 2   |
| Identity | 1    | 4      | 6   |
:::

:::chart{type=line x=Month caption="Open tickets per month"}
```csv
Month;Open;Closed
Jan;12;9
Feb;15;11
```
:::

::chart{type=line src="data/tickets.csv" x=Month caption="Open tickets per month"}
````

- **A Markdown table** as the body. Header and label cells may use inline Markdown.
- **A ` ```csv ` code block** as the body, kept exactly as written.
- **A CSV file** with `src=`, relative to the file that contains the directive. A chart with both `src` and a body is an error.

The body must be exactly one table or one csv block. CSV: the first line is the header; the delimiter is `,` or `;` (read from the header line); quote a field that contains the delimiter (`"1,5"`); blank lines are ignored.

With a `caption` the chart is a numbered figure: it floats like `:::figure`, appears in `::list-of-figures`, and `:ref[id]` points to it. Without a caption it is placed where it is written.

### Attributes

| Attribute | Default | Meaning |
|---|---|---|
| `type` | required | `bar`, `line`, `pie`, `scatter`, `radar`, `risk-matrix`, `waterfall` |
| `caption`, `id` | none | Numbered figure and its `:ref` anchor (`id` needs a `caption`) |
| `src` | none | CSV file instead of a body |
| `x` | first column | Categories (or x values for scatter) |
| `y` | all other columns | Comma-separated value columns, in this order |
| `title`, `xlabel`, `ylabel` | none | Plot title and axis titles |
| `unit` | none | Suffix on value labels and the value axis, e.g. `%`, `h` |
| `ymin`, `ymax` | from data | Value axis range |
| `legend` | `auto` | `auto` (shown for more than one series, and for pie), `none`, `right`, `below` |
| `height` | `0.35` | Plot height as a fraction of the text height |
| `width` | `1` | Plot width as a fraction of the line width |
| `show-data` | off | Also print the data as a table under the chart (inside the figure; lint warns above 25 rows, as it cannot break across pages) |
| `colors` | style palette | Comma-separated colour tokens for the series |
| `numberformat` | document's | `comma` or `point`: how this chart's data is written. Only reading changes; printed numbers keep the document's format |

### Chart types

- **`bar`**: one group per row, one bar per value column. `stacked`, `horizontal` (good for long names), `values` (print each value). The value axis starts at 0 unless a value is negative.
- **`line`**: categories in table order, or a numeric axis when every x cell is a number. An empty cell is a gap. `markers=false` hides the points; `values` labels them.
- **`pie`**: exactly one value column (`y=` picks one). `donut` draws a ring. Labels show percentages; `values` shows the values with `unit` instead. With `legend=none` the labels also name the category. Negative values are an error.
- **`scatter`**: `x` and `y` numeric columns; `label=<column>` prints that column next to each point (the default `x` is then the first other column).
- **`radar`**: one spoke per row, one polygon per value column (e.g. `Current` and `Target`). `max` sets the outer ring. At least 3 rows; no negative values.
- **`waterfall`**: one value column. The first row is the start value; each later row is a change (up and down in different colours); a row whose value is `total` (in German also `Summe`) shows the running total.
- **`risk-matrix`**: one row per risk, with a likelihood and an impact column (1 to `levels`, default 5) and an optional `ID` column. Impact runs left to right and likelihood bottom to top; `x-axis=likelihood` swaps them. Cells are coloured by likelihood × impact from green through yellow to red. With an `ID` column the cells show the IDs and a key under the matrix lists ID and name; without one the cells show the names. `likelihood-labels`/`impact-labels` name the levels, `likelihood-title`/`impact-title`/`key-title` override the generated titles. Other column names: `likelihood=`, `impact=`, `id-column=`.

```markdown
:::chart{type=risk-matrix caption="Risk overview"}
| ID | Risk                  | Likelihood | Impact |
|----|-----------------------|------------|--------|
| R1 | Unpatched VPN         | 4          | 5      |
| R2 | Shared admin accounts | 3          | 4      |
:::

:::chart{type=waterfall unit="h" caption="Effort from estimate to actual"}
| Step            | Hours |
|-----------------|-------|
| Estimate        | 120   |
| Scope additions | 35    |
| Reuse           | -20   |
| Actual          | total |
:::
```

### Numbers and language

- A data cell is a number with an optional sign and a trailing `%` (ignored). The decimal separator follows `numberformat` (see [Document language and numbering](#document-language-and-numbering)). The other separator is an error, never a thousands separator: write `1000`, not `1,000` or `1.000`. Lint names the file, line and column.
- Printed numbers (axes, labels, percentages) use the same separator.
- Data exported with the other separator (for example a CSV with `1.5` in a German document) needs no editing: `numberformat=point` on that chart reads it, and its axes still print `1,5`.
- Generated words follow `lang`: the risk-matrix axis titles and the key title (German "Eintrittswahrscheinlichkeit", "Auswirkung", "Legende"). Recognised words too: the waterfall total keyword and the default likelihood/impact column names (German `Summe`; `Eintrittswahrscheinlichkeit` or `Wahrscheinlichkeit`; `Auswirkung`). English words are always recognised; case does not matter.

### Colours

Series use the style's colour tokens `chart1` … `chart8`; without them a built-in palette that also works for colour-blind readers and in greyscale, led by `accent` when the style has it. The waterfall uses `chartUp`, `chartDown`, `chartTotal`; the risk matrix `riskLow`, `riskMid`, `riskHigh`. All are optional.

## Templates

The template decides how a document looks. Use `druck templates --json` to list all:

| Name | Extends | Description |
|------|---------|-------------|
| `base` | none | Foundational components for all documents |
| `report` | `base` | Extends base; defaults `infobox`'s accent to the `warning` token |
| `examples` | `base` | Shows how to override tables, see the [examples gallery](examples-gallery.md) |
| `consulting` | `base` | Deprecated: use another template with `use: [consulting]`, see [Kits](#kits) |

In a [project](#projects) the list also has the project's own templates.

Every template has all components of `base`, so a document that uses only those can switch to any template. A template can redraw them and add its own. Components for a special purpose come from [kits](#kits).

## Style file

A style file sets colours, fonts, spacing and page size. It is optional, because a template can have a style of its own. Pass it with `--style`, or name it in the `druckform.yaml` of a [project](#projects):

```yaml
$schema: "style-v1"
tokens:
  colors:
    accent:    "#2E5AAC"   # primary accent (borders, headers)
    warning:   "#B26A00"   # warning callouts
    infoboxBg: "#EEF3FB"   # info box background
  fonts:
    main: "TeX Gyre Pagella"   # body font (must be a TeX Gyre or system font)
    mono: "JetBrains Mono"     # monospace font
  spacing:
    blockGap: "0.8em"          # vertical gap between blocks
  page:
    size: a4                   # a4 | letter — default a4
    margin: "2.5cm"            # applied to all four sides unless overridden below
    # top: "3cm"                # per-side overrides; each is optional
    # bottom: "3cm"
    # left: "2cm"
    # right: "2cm"
diagrams:
  mermaid:
    theme: "neutral"           # mermaid theme name
  plantuml:
    skinRef: "skin.puml"       # relative to this style file
```

**Token rules:**
- All color values must be `#RRGGBB` (exactly 6 hex digits, # prefix).
- `fonts.main` and `fonts.mono` must be fonts available in the Docker image. The bundled image includes TeX Gyre fonts and common system fonts.
- All `tokens.*` sub-blocks are optional; the render engine applies defaults for missing tokens.
- Additional token names (e.g. `infoboxBg`) are only meaningful if a component reads them via the style schema.
- The `diagrams` block is entirely optional.
- There is no `fonts.sans` / `\setsansfont`: only `fonts.main` (→ `\setmainfont`) and `fonts.mono` (→ `\setmonofont`) are supported.
- A font can also be `{ name, options }` instead of a bare string, e.g. `main: { name: "Noto Sans", options: "AutoFakeBold=2.2" }`, useful for variable fonts where `\bfseries` would otherwise render as Regular weight. See `docs/extending-druckform.md` §3.1 for details.
- `page.size` is `a4` or `letter`, default **a4**. `page.margin` sets all four margins at once; the per-side `page.top`/`page.bottom`/`page.left`/`page.right` override it individually. All `page` fields are optional. This compiles to `\geometry{…}`, applied after the engine loads `geometry` bare — a custom document shell must call `\geometry{...}` too, never `\usepackage[...]{geometry}` (that raises LaTeX's "Option clash").

## Projects

A project is a folder with a `druckform.yaml`. It sets the template and the style for the documents in it, and has room for your own templates and components:

```
offers/
  druckform.yaml
  brand.yaml
  templates/acme/template.yaml
  components/signature.component.yaml
  2026/offer.md
```

### Set up a project

`druckform.yaml` has two keys, both optional. An empty file is enough to make a folder a project. Any other key is an error.

```yaml
template: acme       # for documents that name none
style: brand.yaml    # a style file, relative to druckform.yaml
```

`brand.yaml` is a normal [style file](#style-file):

```yaml
tokens:
  colors:
    accent: "#7A1F7A"
```

Run this command in the folder `offers` to create the template. It writes `templates/acme/template.yaml`, which you can then [adapt](extending-druckform.md#5-creating--overriding-templates):

```bash
druck new template --name acme
```

`components/signature.component.yaml` is a component for all documents of the project:

```yaml
name: signature
description: "Line for a signature."
form: leaf
params:
  name: { type: string, required: true }
emits: |
  \par\vspace{2em}\noindent\rule{6cm}{0.4pt}\par
  \noindent {{name}}\par
example: |
  ::signature{name="Ada Lovelace"}
```

`2026/offer.md` needs no frontmatter for any of this:

```markdown
# Offer

:::callout{title="Scope"}
Two workshops and a report.
:::

::signature{name="Ada Lovelace"}
```

Check and render it:

```bash
druck lint 2026/offer.md
druck render 2026/offer.md      # writes 2026/offer.pdf
```

`render` replaces an existing PDF. To write it elsewhere, add `--out`. Missing folders are created:

```bash
druck render 2026/offer.md --out offer-final.pdf
```

### Which project is used

`lint` and `render` look for `druckform.yaml` in the document's folder and then in the folders above it. The nearest one counts, so you can start them from any folder. Commands without a document, such as `druck templates` or `druck new`, start in the current folder.

`lint` and `render` print the file they found as `project: <path>`. With `--json` it is in the field `project`.

A style file that is missing or invalid is an error in every command that uses the style. `druck templates`, `druck kit list` and `druck new` don't read it.

### What wins

| | Weakest to strongest |
|---|---|
| Template | `base`, `druckform.yaml`, the document's frontmatter, `--template` |
| Style | defaults of the kits, template, `druckform.yaml`, `--style` |

Only one template is used. Styles are merged, so a stronger one replaces only the values it sets. The exceptions are `mermaid` and `plantuml` under `diagrams`: a style that has one of them replaces that whole section of the weaker style, not single values.

A diagram theme file (`themeVariablesRef` or `skinRef`) that a style file names is looked up next to that style file. One that a template names is looked up in the assets folder, or next to the `--style` file if you pass one.

### Components of a project

The components in `components/` work in every document of the project, with any template and without `use:`. `druck new component --name <name>` creates one there. How to write them is in the [extending guide](extending-druckform.md#4-creating-a-component).

Their names must be new:

| A project component has the name of | What to do |
|---|---|
| a component of `base`, e.g. `callout` | Rename it, or move it into a template of the project, which then redraws `callout` |
| a component of a kit the document uses, e.g. `finding` | Give the kit a [prefix](#prefixes), or delete the project component and redraw the kit's under [`overrides`](extending-druckform.md#58-overriding-a-kits-components) in a template |
| a component of the document's template | Rename one of them |

Names that druckform reserves are not allowed either: `document` (the page), `block:…` (Markdown elements) and the directives `raw`, `include`, `internal` and `draft`.

The same goes for the `:ref` kinds they declare: a kind of druckform or of a kit in use is an error.

### Projects from someone else

TypeScript and JavaScript components are programs. They run on your computer when you render a document in the project, and also with `lint` and the other commands that load components. Before you use a folder from someone else, read the `.ts`, `.js` and `.mjs` files in it.

## Validate before rendering

Run a lint pass to catch authoring errors before triggering the LaTeX pipeline:

```bash
druck lint document.md --style style.yaml --json
```

A `findings` array with `severity: "error"` means the document will fail to render, and `druck lint` exits non-zero. Warnings are informational and do not change the exit code unless you pass `--strict`. In multi-file documents each finding carries a `file` (relative to the root document's directory) next to `line`.

If LaTeX itself fails, `druck render` reports the errors as findings and writes the full log to `<name>.druck.log`, next to where the PDF would be. The output names it as `Log: <path>`, and with `--json` it is in the field `log`.
