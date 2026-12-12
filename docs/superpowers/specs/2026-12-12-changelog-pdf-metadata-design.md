# Changelog component and PDF metadata — design

Date: 2026-12-12
Status: approved approach (A); builder check done

## Intent

Documents that go through several versions need two things druckform does not
give them today:

1. **A version history in the document.** Authors keep the history once, in the
   frontmatter, and place it with `::changelog`, which renders a plain table
   (version, date, change, optional author). Templates restyle it.
2. **PDF metadata.** The rendered PDF carries the document's title, author,
   subject, keywords and language, so viewers show the title instead of the
   file name and archives/search tools can index it.

Underneath both sits a fix to frontmatter parsing: values must arrive exactly as
written, and lists must be available to components.

## Goals

- A `changelog:` frontmatter list, rendered by a new base leaf component
  `::changelog`.
- PDF Info set automatically from frontmatter for every template.
- Frontmatter scalars kept verbatim (`version: 1.0` → `"1.0"`, an unquoted
  `date: 2026-12-11` → `"2026-12-11"` instead of being dropped).
- Structured frontmatter (lists, nested maps) available to components through a
  new `ctx.frontmatterData`, without changing `ctx.frontmatter`.

## Non-goals

- PDF/A. Dropped from this item entirely.
- XMP metadata (needs packages beyond hyperref; the Info dictionary is what
  viewers and `pdfinfo` read).
- Deriving `version` from the changelog. `version` stays an ordinary frontmatter
  value; `{{fm.version}}` already works in declarative components and shells.
- Sorting changelog entries. They render in the order written.
- Typed frontmatter schema validation beyond what exists (required keys).

## Anti-goals

- Breaking existing templates: `ctx.frontmatter` keeps its type
  (`Record<string, string>`) and its current values for every key that is not
  affected by the verbatim fix below.
- A changelog that silently renders nothing when the author made a mistake: lint
  says what is wrong.

## Approaches considered

How components reach structured frontmatter:

- **A. A second, structured view (chosen).** `ctx.frontmatter` stays a string
  map; a new `ctx.frontmatterData` carries the full tree. No template breaks,
  and item 8 (glossary) can reuse it.
- B. Widen `ctx.frontmatter` to hold anything. One field, but every template
  that reads a value as a string has to change: a breaking SDK change.
- C. Special-case `changelog` inside the engine. Smallest, but the next
  structured key needs the same work again.

How authors write entries: a frontmatter list (chosen) over an attribute string
(breaks on `=`/`;` in the text) or a container with a Markdown table (just a
styled table, history not reusable elsewhere).

## Design

### 1. Frontmatter parsing (`src/parse/frontmatter.ts`)

- Parse the YAML block with js-yaml's `FAILSAFE_SCHEMA`, so every scalar is the
  string as written.
- Normalise booleans: a scalar that is exactly `true`, `True` or `TRUE` becomes
  `"true"`; `false`, `False`, `FALSE` becomes `"false"`. (Existing checks compare
  against `"true"`.)
- A key with no value (`key:`), `null`, `Null`, `NULL` or `~` is absent, as
  today.
- **Scalar map** (`frontmatter`, unchanged type): every scalar key; a list whose
  items are all scalars is joined with `", "` (so `keywords: [a, b]` gives
  `"a, b"`); lists containing maps, and maps, are not in the scalar map.
- **Data tree** (`frontmatterData`): the whole parsed block after the same
  scalar normalisation and null removal (nulls inside lists and maps are removed
  too). Type:

  ```ts
  export type FrontmatterValue = string | FrontmatterValue[] | { [key: string]: FrontmatterValue };
  ```

  exported from the SDK.
- `extractFrontmatter` returns `{ frontmatter, frontmatterData, bodyStart }`.
  `ParsedDocument` gains `frontmatterData: Record<string, FrontmatterValue>`
  (included files contribute nothing, as for `frontmatter` today).
- Template frontmatter defaults are applied to `frontmatterData` too (a default
  only fills a key that is absent), so `ctx.frontmatterData.toc` equals
  `ctx.frontmatter.toc`.

### 2. Render context

`RenderCtx` gains `frontmatterData: Record<string, FrontmatterValue>` (read-only
for components, documented next to `frontmatter`). Every place that builds a
`RenderCtx` (composer, preview, any test helper the builder finds) fills it.
MCP must still build and pass its tests; no MCP feature work.

### 3. `::changelog` (base leaf component)

- File `templates/base/components/changelog.ts`, registered in
  `templates/base/template.yaml`.
- Reads `ctx.frontmatterData.changelog`: a list of maps with keys `version`,
  `date`, `change` (all strings) and optional `author`.
- Renders a table with a header row and one row per entry, in the written
  order. Columns: Version, Date, Change, and Author only when at least one entry
  has an author. The change column takes the remaining width and wraps.
- Base styling plain: booktabs rules, no colour. No caption, so it does not
  appear in the list of tables.
- The table may break across pages (header repeats). Inside a box (pull quote,
  callout, figure) it must still render, non-breaking. The component's
  preamble must stand on its own (a template that overrides `block:table` must
  not break `::changelog`).
- Cell text is TeX-escaped. Values are plain text, not Markdown (call:
  frontmatter strings are plain everywhere else too). Newlines inside a value
  (a YAML block scalar) become spaces (call).
- **Column headings** default by `lang`; `en` when `lang` is unset:

  | lang | Version | Date | Change | Author |
  |------|---------|------|--------|--------|
  | en | Version | Date | Change | Author |
  | de | Version | Datum | Änderung | Autor |
  | fr | Version | Date | Modification | Auteur |
  | es | Versión | Fecha | Cambio | Autor |
  | it | Versione | Data | Modifica | Autore |
  | nl | Versie | Datum | Wijziging | Auteur |

  Optional params override single headings: `version`, `date`, `change`,
  `author` (e.g. `::changelog{change="Beschreibung"}`).
- No `changelog` key, or an empty list: renders nothing.
- A malformed `changelog` (see findings below with severity error) makes render
  fail before LaTeX with the same message lint gives, in the same shape as the
  existing frontmatter-settings errors.

### 4. Changelog findings (lint and render)

Checked when the frontmatter has a `changelog` key or the visible document uses
`::changelog`. Component `"changelog"`.

| Condition | Severity |
|-----------|----------|
| `changelog` is not a list | error |
| an entry is not a map | error |
| an entry lacks `version` or `change` (or it is not a string) | error |
| an entry has a key other than `version`, `date`, `change`, `author` | warning |
| `::changelog` used but no `changelog` key, or the list is empty | warning |

Messages name the entry by its 1-based position and its version when present,
e.g. `changelog entry 2 (1.0) has no 'change'`. `date` is optional (call: a
first draft may not have a date yet).

### 5. PDF metadata (composer)

- The composer-owned head gains a `\hypersetup{…}` after the engine core
  packages, emitted for every template:

  | frontmatter | hyperref key |
  |-------------|--------------|
  | `title` | `pdftitle` |
  | `author` | `pdfauthor` |
  | `subtitle` | `pdfsubject` |
  | `keywords` (string, or list joined with `, `) | `pdfkeywords` |
  | `lang` (only when valid) | `pdflang` (the code as written, e.g. `de`) |

- Only keys that are set are emitted; with none set, nothing is emitted.
- Values are TeX-escaped so `&`, `%`, `#`, `_`, `{`, `}`, `~`, `^`, `\` reach
  the PDF as the literal characters; umlauts and other non-ASCII text arrive
  intact (verified with tectonic/xdvipdfmx: `pdfinfo` shows `Täst Titel`).
- Placed before the style and component preambles, so a template can still
  override any key with its own `\hypersetup`.
- `keywords` and `version` are declared in the base template frontmatter (as
  strings), and `changelog` is declared there too, so `druck` lists them.
  `FrontmatterSpec`'s `type` gains `"list"` for `changelog` (informational, like
  `"string"` today).

### 6. Docs, skills, release notes

- `docs/authoring.md`: frontmatter values are kept as written; lists; the
  metadata mapping; `::changelog` with an example.
- `docs/extending-druckform.md`: `ctx.frontmatterData` and `FrontmatterValue`.
- `docs/examples-gallery.md`: `## changelog` (the drift test's `HEADINGS`
  gains it).
- Both `claude-plugin/skills/druckform*/SKILL.md`.
- `.changeset/changelog-pdf-metadata.md`, minor, **Breaking changes first**:
  frontmatter scalars are kept verbatim (`version: 1.0` is now `"1.0"`, not
  `"1"`; numbers keep their written form; unquoted dates are now kept instead of
  dropped); `True`/`TRUE` normalise to `"true"`; a list of plain values under
  any key (e.g. `author: [a, b]`) now appears in `ctx.frontmatter` joined with
  `, ` where it used to be dropped. Then new: `::changelog`, PDF
  metadata, `ctx.frontmatterData`.

### 7. Verification

- Unit tests for the parser (verbatim scalars, booleans, nulls, lists in both
  views), the findings, the component's LaTeX (headings by lang, author column,
  overrides, escaping, empty), and the `\hypersetup` emission.
- Lint/render integration tests for a malformed changelog.
- A render fixture under `tests/fixtures/documents/changelog/` with a changelog
  long enough to break across a page, one entry with special characters, one in
  a callout, and all metadata keys. Rendered by hand (CI mocks tectonic):
  `pdfinfo` shows Title, Author, Subject, Keywords.
- Prewarm stays in sync (the prewarm-sync test); add packages only if the
  component needs new ones.

## Left to the builder

- The LaTeX mechanism for the changelog table and its in-box fallback.
- Exact wording of messages beyond the example above.
- Where in lint/render the changelog check lives, following the
  `landscapeFindings` pattern.

## Note on branches

This branch starts from main without the landscape/long-table work (PR #28).
Expect small conflicts in `templates/base/template.yaml`, the docs and the drift
test when both land.
