# Landscape pages and page-breaking tables — design

Date: 2026-12-12 · Status: for review

## Intent

Some content is wider than a portrait page: wide tables, timelines, diagrams.
Authors need to put that content on a landscape page without leaving
Markdown. Tables also need to continue onto the next page when they are
longer than the space left. Today a long table runs off the bottom of the
page without any warning.

Today base `block:table` renders a `tabularx`, which never breaks. Nothing
in base rotates a page. `\druckImageMaxHeight` and `\druckDiagramMaxHeight`
are defined as `0.82\textheight` and expand where they are used.

## Goals

1. A `:::landscape` container in base puts its content on one or more
   landscape pages.
2. Every base table can break across pages. The header row repeats on each
   page. A caption appears once, above the table on its first page, and the
   table appears once in the list of tables.
3. Images, diagrams and tables inside `:::landscape` size to the landscape
   page with no author action.
4. Templates can change what a landscape page looks like through one hook,
   `\druckLandscapeHook`.

## Non-goals

- Landscape orientation for a whole document. That is page geometry, set by
  the template.
- Headers and footers that turn with the content. They stay in their portrait
  position (see Decisions). Templates can use the hook to change that.
- A "(continued)" caption on later pages of a table. The repeated header row
  is enough, and the wording would depend on the language.
- Breaking a table that sits inside a box (see Decisions). It falls back to
  today's non-breaking table.
- The MCP package (`druckform-mcp`): it must still build and pass its tests,
  nothing more.

## Anti-goals

- A table that renders worse than it does today in any context: lost column
  widths, lost `.compact` or `.numeric` styling, a missing caption or label,
  or a TeX error inside a callout, figure or pull quote.
- A landscape page that shows up in the viewer upright with sideways text.
  It must carry the PDF page rotation, so viewers and printers turn it.
- A new package that the offline Docker image cannot load (see Constraints).

## Constraints

- Every package a render can load must be in `docker/tectonic-prewarm.tex`.
  `tests/integration/prewarm-sync.test.ts` enforces this.
- Every component's preamble is emitted for every document. The new
  `\usepackage` lines therefore reach every document's preamble, which is
  accepted. Beyond the table change below, documents that use neither
  feature must typeset the same.
- The engine is tectonic (XeTeX). Rotation must work under XeTeX.
- Release notes list breaking changes first, under **Breaking changes**.
- Specs, commits and docs describe the feature generically. They do not name
  where the request came from.

## Approaches

The tables part had three options:

1. **Every table can break where it's allowed to (chosen).** Base switches
   from `tabularx` to `xltabular`, which combines `tabularx` with
   `longtable`. Inside a box, where `longtable` cannot work, the output falls
   back to `tabularx` through a TeX-level check. Nobody has to think about
   it, and no table overflows unnoticed. The cost is a breaking change to
   every table's output.
2. **A `.long` class to opt in.** Existing output stays the same. Rejected
   because authors must remember the class, and a forgotten one still
   overflows.
3. **Switch automatically above a row count.** Rejected because whether a
   table fits depends on row height and the space left on the page, not on
   the number of rows.

The landscape part had one sensible design: `pdflscape`'s `landscape`
environment. It is the standard LaTeX way to rotate a page, it sets the PDF
`/Rotate` key, and inside it `\textwidth`, `\textheight` and `\linewidth`
take landscape values. Rotating content in a box (`rotating`, `adjustbox`)
does not let content flow over several pages and does not rotate the page
for the viewer.

## Decisions

### `:::landscape`

- A base container component named `landscape`, with no parameters. Its
  children render inside `\begin{landscape}…\end{landscape}` from
  `pdflscape`.
- The environment starts and ends with a new page (lscape's behaviour). Its
  content may run over several landscape pages.
- `\druckLandscapeHook` runs right after `\begin{landscape}`. The engine core
  defines it as empty (`\newcommand{\druckLandscapeHook}{}`), next to
  `\druckImageMaxHeight`. A template changes it with `\renewcommand`.
- Headers and footers stay where they are on a portrait page. Once the
  viewer has turned the page, they run along its side.
- Images and diagrams need no change: their size caps expand to the
  landscape `\textheight` and `\linewidth` inside the environment. The
  acceptance tests prove this.
- `:::landscape` belongs at the top level of the document. Placing it
  anywhere else produces an error in
  `druck lint` and in `druck render`. The render error names the line and
  says to move the block to the top level. It replaces the TeX error the
  user would get otherwise. It follows the same lint/render reporting path
  as the existing table findings. "Anywhere else" means any parent other
  than the document root: another directive container (including another
  `:::landscape`), a list item, or a blockquote. lscape needs outer
  vertical mode in all of these cases. *(My call.)*

### Tables

- When `xltabular` is possible, base `block:table` emits it. The column
  spec, width factors, alignment, `.numeric`, `.compact` and the header
  styling all stay as they are now.
- The layout of an `xltabular`:
  - first head: the caption with its label (if any), `\toprule`, the header
    row, `\midrule`, then `\endfirsthead`
  - head on later pages: `\toprule`, the header row, `\midrule`, then
    `\endhead`
  - last foot: `\bottomrule`, then `\endlastfoot`
  - a page break in the middle of the table draws no rule at the bottom of
    the page. That last point is my call and can be changed.
- The caption uses longtable's own `\caption`, so it is numbered as a table,
  appears in `::list-of-tables` once, and works with
  `figure-numbering: section` and `:ref[id]{kind=tab}`. `\LTcapwidth` is set
  to `\linewidth` around the table, so the caption is as wide as today's
  `\captionof` caption.
- A box can't hold a page-breaking table. The output uses
  `\par\ifinner <today's tabularx output> \else <xltabular output> \fi`.
  Today's output is the existing minipage plus `\captionof` form, so a
  caption still works inside a box. Inside a box TeX is in internal vertical
  mode, so `\ifinner` is true there: minipage, pull quote, figure float.
  Elsewhere it is false: the page body, list items, callouts (a plain
  environment), and landscape.
  - A plain duplicated body in each branch is fine.
  - So is one body that both branches reuse. The builder decides.
- A table inside a list item stays aligned with the item text, as it is now.
  `longtable` positions itself relative to the text block. The builder sets
  `\LTleft`/`\LTright` so the table starts at the list indent and is
  `\linewidth` wide.
- `.compact` wraps the table in the same `{\small\renewcommand{\arraystretch}{0.85} … }`
  group in both branches.
- Templates that override `block:table` are untouched.
- `\ifinner` is the whole safety guarantee. Every box TeX builds
  (`\parbox`, `\fbox`, `minipage`, a non-breakable `tcolorbox`, a float)
  puts its content in internal vertical mode, so a box a user template
  adds is covered too. The shipped `consulting` and `report` templates
  override no container with a box. I checked their component lists.
- Header cells are typeset again on every page. A footnote in a header cell
  would repeat, so footnotes in header cells are a documented limitation.
  `:ref` and inline code in header cells must work, and a unit test with
  both in a header cell covers this. *(My call.)*
- Spacing: `\LTpre` and `\LTpost` are set to `\medskipamount` around the
  table. This matches today's captioned tables. `\LTcapskip` keeps its
  default. *(My call.)*

### Prewarm

`docker/tectonic-prewarm.tex` gains `xltabular` (which pulls in `longtable`)
and `pdflscape`. The warm document runs one small `xltabular` with a caption
and one `landscape` page, so the files they load at run time are cached.
The prewarm-sync test is extended if needed, so it keeps checking every
base preamble package.

## Breaking changes (for the release notes)

- **Base tables are now `xltabular` and break across pages.** The LaTeX
  output of every table changes. A table is no longer part of the
  surrounding paragraph, so it is not indented. The space above and below it
  follows `longtable` (`\LTpre`/`\LTpost`). A captioned table is no longer
  kept on one page. Its caption stays with the first rows, and the header
  row repeats on later pages.
- **Inside a box, a table keeps today's non-breaking output** (minipage,
  pull quote, figure float).

## Acceptance

These are checked by a real tectonic render of a fixture,
`packages/druckform/tests/fixtures/documents/landscape/index.md`:

- In `pdfinfo -f 1 -l <n>` (or an equivalent check), only the pages from
  `:::landscape` carry `/Rotate 90`. The pages before and after are upright.
- In the landscape block, an image wider than the portrait text width is
  scaled to the landscape text width, wider than it could be on a portrait
  page.
- A 60-row captioned table in the landscape block spans at least two pages.
  The header row appears on each page (checked with `pdftotext`). The list
  of tables lists the caption once. A `:ref` to it resolves, with no `??`.
- A 60-row table on a portrait page also breaks across pages.
- A captioned table inside a `:::pullquote` (a box) still renders as one
  block with its caption, and the render has no TeX error.
- A table inside a list item lines up with the item text.
- A `:::landscape` nested in a `:::callout` gives a lint error and a render
  error that name the line.
- A template's `\renewcommand{\druckLandscapeHook}{…}` takes effect on the
  landscape pages (unit test on the emitted LaTeX, plus one render).

Unit tests cover the emitted LaTeX: the `\ifinner` structure, the head and
foot layout, the caption and label in the first head only, `.compact` and
widths in both branches, and the landscape wrapper with its hook call.
Existing table snapshots and tests change to the new output.

## Docs

- `docs/authoring.md`: `:::landscape`, and the fact that tables break across
  pages.
- `docs/extending-druckform.md`: `\druckLandscapeHook`, and that a
  `block:table` override decides breaking for itself.
- `docs/examples-gallery.md`: a `landscape` entry (the gallery drift test
  expects one per component).
- Both `claude-plugin/skills/druckform*/SKILL.md`.
- A changeset (`@druckform/core`: minor) with **Breaking changes** first.

## Left to the builder

- How landscape pages look in templates with asymmetric margins
  (`consulting`). The deliverable is the hook and a working baseline proven
  on base. Per-template landscape geometry is out of scope.

- Whether both `\ifinner` branches get a duplicated body or share a stored
  one.
- The exact `\LTleft`/`\LTright` handling for list items. The test above is
  the contract.
- Whether `pdflscape` sets `/Rotate` under XeTeX in the tectonic bundle
  version in use. If it does not, set it with
  `\special{pdf: put @thispage <</Rotate 90>>}` on every landscape page, for
  example through `\druckLandscapeHook` or a shipout hook. The `pdfinfo`
  acceptance check decides.
- How the nesting check finds `:::landscape` inside another container,
  reusing the shape of `tableFindings`.
