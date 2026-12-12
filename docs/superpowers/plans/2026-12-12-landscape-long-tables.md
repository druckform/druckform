# Landscape pages and page-breaking tables Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A base `:::landscape` container that puts content on rotated pages, and base tables that break across pages with a repeating header.

**Architecture:** `:::landscape` is a declarative YAML container that wraps its children in `pdflscape`'s `landscape` environment and calls `\druckLandscapeHook`. That hook is defined empty in `ENGINE_CORE`. A new `landscapeFindings` check rejects a nested `:::landscape` in lint and stops render before compile. Base `block:table` emits `\par\ifinner <today's tabularx output>\else <xltabular output>\fi`, so tables break where `longtable` can and keep today's output inside boxes.

**Tech Stack:** TypeScript (zod, `exactOptionalPropertyTypes`), vitest, LaTeX via tectonic (XeTeX), pnpm monorepo, biome.

**Spec:** `docs/superpowers/specs/2026-12-12-landscape-long-tables-design.md`

## Global Constraints

- All paths below are relative to `packages/druckform/` unless they start with `docs/`, `docker/`, `claude-plugin/` or `.changeset/`. Those paths are relative to the repo root.
- Every package a render can load must be listed in `docker/tectonic-prewarm.tex` (`tests/integration/prewarm-sync.test.ts` enforces this). The warm document must also *exercise* each new package.
- `\druckLandscapeHook` is defined in `ENGINE_CORE` as `\newcommand{\druckLandscapeHook}{}`. Templates change it with `\renewcommand`.
- The nesting rule counts a component node as a parent unless its name is `internal` or `draft`. Those two are transparent visibility markers, see `src/latex/composer.ts:256`. Containers are recognised only at column 0 (`CONTAINER_OPEN_RE`, `src/parse/parser.ts:18`), so a `:::landscape` cannot sit inside a list item or a blockquote. Only directive parents need checking.
- Before every commit run `pnpm biome check .` and `pnpm -w build` from the repo root.
- Stage files by explicit path only. Never stage `docs/comments.md` or `packages/druckform-mcp/tests/fixtures/.!68436!zipslip.zip`.
- Specs, commits, docs and the changeset describe features generically. They never name a client or where the request came from.
- The release notes list **Breaking changes** first.
- `druckform-mcp` must still build and pass its tests. Nothing else in it changes.

## Review Focus

1. **A captioned table inside a box** (pull quote, figure, minipage). It must still take the `\ifinner` branch with caption and label, with no TeX error. Task 3 pins this with a unit test that checks the branch structure, and Task 4 with a real render.
2. **A table in a list item.** It must line up with the item text, not with the page margin. Task 4 verifies this by render.
3. **Header cells containing `:ref` or inline code.** The header is emitted twice in the `xltabular` branch, in the first head and the repeated head, and both copies must compile. Task 3 adds a unit test and Task 4 renders it.
4. **`/Rotate` under XeTeX.** If `pdflscape` does not set it in this tectonic bundle, the pages show upright with sideways text. Task 4 checks this with `pdfinfo`.
5. **A `:::landscape` inside `:::internal` / `:::draft`.** This must not be flagged. Task 2 has a test for it.

---

### Task 1: `:::landscape` container and hook

**Files:**
- Modify: `src/latex/composer.ts` (`ENGINE_CORE`)
- Create: `templates/base/components/landscape.component.yaml`
- Modify: `templates/base/template.yaml` (register `landscape` after `pagebreak`)
- Modify: `docker/tectonic-prewarm.tex`
- Test: `tests/unit/landscape-component.test.ts`

**Interfaces:**
- Produces: component `landscape` (container, no params). Its emitted LaTeX is exactly:
  ```
  \begin{landscape}
  \druckLandscapeHook
  <children>
  \end{landscape}
  ```
  Its preamble is `\usepackage{pdflscape}`, and `ENGINE_CORE` contains `\newcommand{\druckLandscapeHook}{}`.

- [ ] **Step 1: Write the failing tests.** Follow the pattern in `tests/unit/component-declarative.test.ts` or `composer-document.test.ts` for composing a document with the base template. Write these tests:
  - `landscape wraps children in the landscape environment with the hook`: composing `:::landscape\nWide text.\n:::` yields LaTeX containing `\begin{landscape}\n\druckLandscapeHook\n`, `Wide text.` and `\end{landscape}`, in that order.
  - `engine core defines an empty landscape hook`: `ENGINE_CORE` contains `\newcommand{\druckLandscapeHook}{}`.
  - `pdflscape is loaded`: the composed preamble contains `\usepackage{pdflscape}`.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `pnpm vitest run tests/unit/landscape-component.test.ts`. Expected: FAIL (unknown component / missing string).
- [ ] **Step 3: Implement.**
  - Add the hook line to `ENGINE_CORE`, after `\druckImageMaxHeight`, with a comment that templates may `\renewcommand` it.
  - Write the YAML component in the shape of `pullquote.component.yaml`: `form: container`, `params: {}`, `slots: children: true`, the preamble, the `emits` above, and `example: ":::landscape\nA wide table or diagram.\n:::"`. Give it a one-line description.
  - Register it in `template.yaml`.
- [ ] **Step 4: Add `pdflscape` to the prewarm.** In `docker/tectonic-prewarm.tex`, add `\usepackage{pdflscape} % landscape` under "Component preambles". Add `\begin{landscape}Warm.\end{landscape}` to the document body.
- [ ] **Step 5: Run the tests and confirm they pass.** Run `pnpm vitest run tests/unit/landscape-component.test.ts tests/integration/prewarm-sync.test.ts`. Expected: PASS.
- [ ] **Step 6: Run the full core suite.** Run `pnpm vitest run`. Expected: all pass. If a snapshot of the composed preamble or the component list changes because of the new component or hook, update it and say so in the report.
- [ ] **Step 7: Commit.** Use the message `feat(landscape): :::landscape container and \druckLandscapeHook`.

### Task 2: Reject nested `:::landscape` in lint and render

**Files:**
- Create: `src/parse/landscape-findings.ts`
- Modify: `src/commands/lint.ts` (next to `tableFindings`, line ~214)
- Modify: `src/commands/render.ts` (an error exit before compose, modelled on the `settingsErrors` block at line ~243)
- Test: `tests/unit/landscape-findings.test.ts`, `tests/integration/lint.test.ts`, `tests/integration/render.test.ts`

**Interfaces:**
- Consumes: the component name `landscape` from Task 1.
- Produces: `landscapeFindings(visibleDoc: ParsedDocument): Finding[]`. For each `landscape` component node whose nearest non-transparent ancestor is another component node, it returns one finding with these fields:
  - `severity: "error"`
  - `component: "landscape"`
  - `message: "landscape must be at the top level of the document (it is inside '<parent name>')"`
  - `line`: the landscape block's `sourceLine`
  - `file`: the path relative to the root document, computed as `fileOf` in `table-findings.ts` computes it

  `internal` and `draft` parents are transparent: the check looks through them to their own parent.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/landscape-findings.test.ts`. Use `parseDocument` on string input, the same way other parser tests do.
  - `top-level landscape has no findings`
  - `landscape inside callout is an error naming callout and the landscape line`: this document gives one finding, with `line: 2`, a message containing `'callout'`, and `severity: "error"`:
    ```
    :::callout{title="x"}
    :::landscape
    a
    :::
    :::
    ```
    If the parser closes containers differently for nesting, use whatever nesting syntax the parser test files use.
  - `landscape inside landscape is an error`
  - `landscape inside internal at top level has no findings`
  - `landscape inside internal inside callout names callout`
- [ ] **Step 2: Run the tests and confirm they fail.** Run `pnpm vitest run tests/unit/landscape-findings.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `landscapeFindings`** as a recursive walk that passes down the nearest non-transparent parent name.
- [ ] **Step 4: Run the tests and confirm they pass.** Expected: PASS.
- [ ] **Step 5: Wire it into lint and render, with tests first.**
  - In `tests/integration/lint.test.ts`, add `nested landscape is a lint error`, using the existing pattern for temp-file documents.
  - In `tests/integration/render.test.ts`, add `nested landscape stops render before compile`. tectonic is mocked there. Assert:
    - the result has `status: "error"`;
    - its findings include the landscape message;
    - the mocked `runTectonic` was not called;
    - the process exits with 1, matching how the existing `settingsErrors` test asserts that.

  Run both tests and confirm they fail. Then wire it in:
  - In `lint.ts`, push `...landscapeFindings({ ...doc, nodes: visibleNodes })`.
  - In `render.ts`, compute `visibleNodes` before compose (or reuse it if it is already computed there). If `landscapeFindings` returns anything, emit an error result shaped like the `settingsErrors` block, with `summary` set to the first message, and `process.exit(1)`.

  Run both tests again and confirm they pass.
- [ ] **Step 6: Run the full suite.** Run `pnpm vitest run`. Expected: all pass.
- [ ] **Step 7: Commit.** Use the message `feat(landscape): nested :::landscape is an error in lint and render`.

### Task 3: Page-breaking base tables (`xltabular` with an `\ifinner` fallback)

**Files:**
- Modify: `templates/base/components/block-table.ts`
- Modify: `docker/tectonic-prewarm.tex`
- Test: `tests/unit/block-table-attrs.test.ts`, `tests/unit/block-components-structured.test.ts`, and the other files that assert on table output: `tests/unit/tokens-to-latex.test.ts`, `tests/unit/composer-gfm.test.ts`, `tests/integration/gfm-render.test.ts`, `tests/integration/document-override.test.ts`, `tests/integration/examples-gallery.test.ts`, plus any `__snapshots__`.

**Interfaces:**
- Produces: the output of base `block:table` `render()` (no new exports). A non-empty table now renders as follows. `<fallback>` is exactly what `render()` returns today for the same element, unchanged, including the minipage, `\captionof` and `.compact` forms.
  ```
  \par\ifinner
  <fallback>
  \else
  {<compact prefix>\druckLongTableSetup
  \begin{xltabular}{\linewidth}{<cols>}
  <caption line>\toprule
  <header>
  \midrule
  \endfirsthead
  \toprule
  <header>
  \midrule
  \endhead
  \bottomrule
  \endlastfoot
  <body>
  \end{xltabular}}
  \fi
  ```
  The placeholders:
  - `<compact prefix>` is `\small\renewcommand{\arraystretch}{0.85}` for `.compact`, and empty otherwise.
  - `<caption line>` is `\caption{<caption>}<label>\\` followed by a newline when there is a caption, and empty otherwise. `<label>` is `\label{tab:<sanitized id>}` when there is an id.
  - `<cols>`, `<header>` and `<body>` are the strings used today.
  - The preamble gains `\usepackage{xltabular}` and a `\druckLongTableSetup` definition. The definition is wrapped in `\makeatletter`…`\makeatother`. It sets `\LTpre` and `\LTpost` to `\medskipamount`, `\LTcapwidth` to `\linewidth`, and `\LTleft`/`\LTright` so the table starts at the current list indent (`\@totalleftmargin`) and is `\linewidth` wide. Task 4's render confirms the exact `\LTleft`/`\LTright` values, and Task 4 may change them.

- [ ] **Step 1: Write the failing tests** in `tests/unit/block-table-attrs.test.ts`:
  - `plain table: fallback branch is today's tabularx`: the output starts with `\par\ifinner\n`, contains the old exact tabularx string between `\ifinner\n` and `\n\else`, and ends with `\fi`.
  - `plain table: xltabular branch has first head, repeated head and last foot`: the else-branch contains, in order, `\begin{xltabular}{\linewidth}{`, `\endfirsthead`, `\endhead`, `\bottomrule\n\endlastfoot`, the body rows and `\end{xltabular}`. The header row appears exactly twice in the else-branch.
  - `captioned table: caption and label only in first head`: with `caption: "Costs"` and `id: "costs"`, the else-branch contains `\caption{Costs}\label{tab:costs}\\` once, before `\endfirsthead`, and contains no `\captionof`. The fallback branch contains `\captionof{table}{Costs}\label{tab:costs}`.
  - `compact and widths apply in both branches`: with `.compact` and `widths: [1,3]`, both branches contain `\renewcommand{\arraystretch}{0.85}` and `\hsize=0.5\hsize` / `\hsize=1.5\hsize`.
  - `header cell with ref and code is emitted in both heads`: a header cell `\ref{tab:x} \texttt{a}` appears twice in the else-branch and once in the fallback.
  - `preamble loads xltabular and defines the long-table setup`
- [ ] **Step 2: Run the tests and confirm they fail.** Run `pnpm vitest run tests/unit/block-table-attrs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Extract today's body of `render()` into `fallbackTable(...)`. Add `longTable(...)` that builds the else-branch. Make `render()` return the wrapper. Factor out the shared `cols`, `header` and `body` computation so neither branch duplicates logic. Update the preamble.
- [ ] **Step 4: Run the tests and confirm they pass.** Expected: PASS.
- [ ] **Step 5: Update the existing tests.** Run `pnpm vitest run` and update every failing table assertion to the new output. Where a test asserted the exact old string, assert that the fallback branch equals it (`toContain`) rather than deleting the check. Update snapshots with `-u` only after reading the diff, and only for table output. List every updated file in the report.
- [ ] **Step 6: Update the prewarm.** Add `\usepackage{xltabular} % block:table (page-breaking tables)` to `docker/tectonic-prewarm.tex`. Exercise it in the body with one captioned table:
  ```
  \begin{xltabular}{\linewidth}{X}\caption{Warm}\\\toprule A\\\midrule\endfirsthead A\\\endhead\bottomrule\endlastfoot B\\\end{xltabular}
  ```
  Run `pnpm vitest run tests/integration/prewarm-sync.test.ts`. Expected: PASS.
- [ ] **Step 7: Run the full suite.** Run `pnpm vitest run`, then run the MCP package tests with `pnpm --filter druckform-mcp test`, or whatever its script name is. Expected: all pass.
- [ ] **Step 8: Commit.** Use the message `feat(tables)!: base tables break across pages (xltabular)`.

### Task 4: Fixture and real-render acceptance

**Files:**
- Create: `tests/fixtures/documents/landscape/index.md` (and reuse `../tables/chart.png` by copying it to `landscape/chart.png`)
- Modify (only if the render shows it is needed): `templates/base/components/block-table.ts` (`\druckLongTableSetup`), `templates/base/components/landscape.component.yaml`, `src/latex/composer.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3.

- [ ] **Step 1: Write the fixture.** It needs frontmatter `title`, `lang: de` and `figure-numbering: section`, then these sections:
  1. A portrait section with a paragraph, `::list-of-tables`, and a 60-row two-column table with an attribute line `{caption="Portrait long" #portrait-long}`.
  2. A bullet list whose second item contains a 3-row table, indented as the item's content.
  3. A `:::pullquote` containing a 3-row table with `{caption="Boxed" #boxed}`.
  4. A `:::landscape` block containing:
     - a 60-row five-column table with caption `Landscape long` and id `landscape-long`, whose header cells include `` `code` ``;
     - the image `![Chart](chart.png){width=100%}`, using whatever image-width syntax the `tables` fixture uses;
     - a sentence ``See :ref[landscape-long]{kind=tab}.``
  5. A portrait closing paragraph.
- [ ] **Step 2: Render with the local engine.** Run `node dist/cli.js render tests/fixtures/documents/landscape/index.md -o /tmp/landscape.pdf --engine local`, after `pnpm -w build` (match the flags the CLI actually takes). Expected: `status: ok`, with no LaTeX errors in the output.
- [ ] **Step 3: Check rotation.** Run `pdfinfo -f 1 -l 999 /tmp/landscape.pdf | grep rot`. Expected: `rot: 90` only on the pages of the landscape block, and `rot: 0` on all others. If every page shows `rot: 0`, `pdflscape` did not rotate under XeTeX. Then add `\special{pdf: put @thispage <</Rotate 90>>}` to every landscape page (for example via `\AddToHook{shipout/before}` while inside the environment, or `everyshi`). Record a Ruling, add any new package to the prewarm, and re-check.
- [ ] **Step 4: Check text.** Run `pdftotext -layout /tmp/landscape.pdf - | less`, or grep the output.
  - The landscape table's header row appears on each of its pages, and it spans at least two pages.
  - The portrait 60-row table spans at least two pages.
  - The list of tables shows `Portrait long`, `Boxed` and `Landscape long`, once each.
  - There is no `??` anywhere.
  - The `:ref` reads `Tabelle 4.1` (or whatever the section number is).
- [ ] **Step 5: Check the layout visually.** Run `pdftoppm -png -r 50` for the relevant pages and look at them:
  - the list-item table starts at the item's text indent, not at the page margin;
  - the pull-quote table renders as one block with its caption;
  - the landscape image is wider than the portrait text width;
  - captions are as wide as the table.

  If the list-item table is misaligned, fix `\druckLongTableSetup`. Then update the Task 3 preamble test, re-run `pnpm vitest run`, and re-render.
- [ ] **Step 6: Check the hook.** Render once more with a scratch copy of the fixture that adds a `::raw` (or the documented escape-hatch) block `\renewcommand{\druckLandscapeHook}{\thispagestyle{empty}}` before the landscape block. Expected: the first landscape page has no page number. Do not commit the scratch copy.
- [ ] **Step 7: Commit.** Commit the fixture, the image and any fixes, with the message `test(landscape): render fixture for landscape and long tables`. Record the `pdfinfo` and `pdftotext` evidence in the report.

### Task 5: Docs, skills and changeset

**Files:**
- Modify: `docs/authoring.md`, `docs/extending-druckform.md`, `docs/examples-gallery.md`
- Modify: `tests/integration/examples-gallery-drift.test.ts` (add `landscape: "## landscape"` to `HEADINGS`)
- Modify: `claude-plugin/skills/druckform/SKILL.md`, `claude-plugin/skills/druckform-authoring/SKILL.md` (or the actual skill paths matching `claude-plugin/skills/druckform*/SKILL.md`)
- Create: `.changeset/landscape-long-tables.md`

- [ ] **Step 1: Write the failing test.** Add `landscape` to `HEADINGS`, then run `pnpm vitest run tests/integration/examples-gallery-drift.test.ts`. Expected: FAIL (heading not found).
- [ ] **Step 2: Add the gallery entry.** Add a `## landscape` section to `docs/examples-gallery.md`. Its fenced snippet must equal the component's `example` exactly, and one sentence explains it. Re-run the test. Expected: PASS.
- [ ] **Step 3: Write the docs.**
  - `authoring.md`:
    - the `:::landscape` container: top level only, each block starts and ends on a new page, images and tables size to the landscape page;
    - tables now break across pages, with a repeating header and the caption on the first page;
    - inside a box (pull quote, figure) tables don't break;
    - a footnote in a header cell repeats on every page, so avoid it.
  - `extending-druckform.md`: `\druckLandscapeHook`, with a `\renewcommand` example, and that a `block:table` override decides page breaking for itself.
  - Both SKILL.md files get one line each for landscape and for page-breaking tables.
- [ ] **Step 4: Write the changeset.** Use `"@druckform/core": minor`, with a one-paragraph summary and then **Breaking changes** first:
  - **Base tables are now `xltabular` and break across pages.** Every table's LaTeX output changes. A table is no longer part of the surrounding paragraph, so it is no longer indented. The space around it is `\medskipamount`. A captioned table is no longer kept on one page: its caption stays with the first rows, and the header row repeats.
  - **Inside a box (pull quote, figure, minipage) a table keeps the previous non-breaking output.**
  - **Templates that override `block:table` are unaffected.**

  Then a **New** section: `:::landscape`, `\druckLandscapeHook`, and the lint/render error for a nested `:::landscape`.
- [ ] **Step 5: Run the checks.** Run `pnpm vitest run`, `pnpm biome check .` and `pnpm -w build`. Expected: all green.
- [ ] **Step 6: Commit.** Use the message `docs: landscape pages and page-breaking tables`.
