# Table control, document language, per-section numbering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tables get a Markdown attribute line (caption, id, widths, classes); frontmatter `lang` localises LaTeX labels; `figure-numbering: section` numbers figures and tables per section; `:ref{kind=tab}`, `::list-of-figures`, `::list-of-tables`.

**Architecture:** One pure module (`latex/table-attrs.ts`) recognises and validates the attribute line; the emitter uses it to build the table's `attrs` payload and the lint checker (`parse/table-findings.ts`) uses it to report problems with file:line. One pure module (`latex/document-settings.ts`) turns frontmatter `lang` / `figure-numbering` into preamble lines or errors; the composer adds the lines to its head, lint and render turn the errors into findings. Base components (`block:table`, `ref`, two new leaves) do the LaTeX.

**Tech Stack:** TypeScript (ESM, `exactOptionalPropertyTypes`), zod, markdown-it, vitest, biome, LaTeX via tectonic (XeTeX).

**Spec:** `docs/superpowers/specs/2026-12-11-table-control-figure-numbering-design.md`

## Global Constraints

- Public repo: commits, changeset, docs and comments carry generic motivation only. No client, report or third-party template names.
- New LaTeX packages allowed: `babel` (composer, only when `lang` is set) and `capt-of` (`block:table` preamble). Each must be added to `docker/tectonic-prewarm.tex` (babel with all six language options) — `tests/integration/prewarm-sync.test.ts` guards this. No new npm dependencies. Contracts stay `schemaVersion: "1"`.
- Anti-goal (spec): a document without `lang`, `figure-numbering` or table attributes renders a byte-identical LaTeX **body**, and a byte-identical head when it has no table (the only allowed preamble change is `capt-of` in `block:table`'s static preamble).
- `lang` values → babel option, verbatim: `en`→`english`, `de`→`ngerman`, `fr`→`french`, `es`→`spanish`, `it`→`italian`, `nl`→`dutch`. Emitted as `\usepackage[<option>]{babel}` after `\usepackage{fontspec}` and before `\usepackage{hyperref}`, only when `lang` is set.
- Unknown lang message, verbatim: `unknown lang '<v>' (supported: en, de, fr, es, it, nl)`. Invalid numbering message, verbatim: `figure-numbering must be 'global' or 'section'`. Both are errors (component `frontmatter`) in lint, and render fails with them before LaTeX runs.
- `figure-numbering: section` → `\counterwithin{figure}{section}` and `\counterwithin{table}{section}` after the engine core. Default `global` emits nothing.
- Table attribute line: a paragraph consisting solely of one `{ … }` block, directly after a table (blank line between); parsed with `parseDirectiveAttributes`; only the first such paragraph is consumed; it renders nothing.
- Table payload: `attrs: { caption?: string; id?: string; widths?: number[]; classes: string[] }`, always present; `caption` is pre-rendered inline LaTeX; `id` raw; `widths` only when valid.
- Width factors: `f_i = n · w_i / Σw`, column `>{\hsize=<f_i>\hsize …}X`.
- Labels: `tab:<sanitizeLabelId(id)>`; `ref` `kind=tab` emits `\ref{tab:<sanitized>}`.
- Lint messages, verbatim: `widths has <k> values but the table has <n> columns` (error); `widths must be positive numbers: '<raw>'` (error); `table id '<id>' has no caption, so it has no number to reference` (warning); `unknown table attribute '<key>'` (warning); `unresolved table reference: <x>` (warning). All carry `file:line` (file relative to the root document's directory, posix) of the attribute line (or of the `:ref` for the last one), computed on the profile-filtered tree, and appear in render warnings too.
- Release notes: a **Breaking changes** section first (a `{…}` paragraph directly after a table is now consumed as table attributes).
- `packages/druckform-mcp` is out of scope but must still build and pass its tests.
- Before every commit: `pnpm biome check .` from the repo root and `pnpm -w build`. Stage files by explicit path only (never `git add -A`). Run tests with `pnpm --filter @druckform/core exec vitest run <file>`; the full suite is `pnpm --filter @druckform/core test`.

## Rulings made while planning (spec silent)

- Validation lives in one function used by emitter and lint, so render and lint never disagree on what is valid.
- The caption is Markdown: rendered through the emitter's inline renderer (`markdown.parseInline` + the existing inline path), so `*x*` and LaTeX specials work.
- A table whose attribute line has errors still renders: invalid `widths` is dropped, everything else applies.
- `classes` keeps every class (including unknown ones); base acts on `compact` and `numeric` only.
- `table-numeric-align` is declared in base `template.yaml` (optional string) and read by `block:table` from `ctx.frontmatter`; only `"true"` enables it.
- The no-blank-line form (attribute line swallowed as a table row) is not supported in this plan.

## Review Focus

1. **Braces inside the caption** — `{caption="Set {a,b}"}` must parse as one attribute block with caption `Set {a,b}` (match `^\{([\s\S]*)\}$` on the trimmed raw inline content, not a non-greedy brace scan). (Task 2 test.)
2. **Attribute line after a table inside a container** — a table plus attribute line inside `:::callout` or an included file is consumed and linted with the right file:line. (Task 2 and Task 5 tests.)
3. **LaTeX specials in caption and id** — `caption="50% & more"` renders `50\% \& more`; `#a_b` labels as `tab:` + the same sanitisation `ref` uses, so `:ref[a_b]{kind=tab}` matches. (Task 3 test.)
4. **Numeric detection edge cases** — `82,0 %`, `1.234`, `-5`, `268 T€`, `12 $` are numeric; `n/a`, `Alpha`, `v2` are not; a column with an empty cell plus numbers is numeric; an all-empty column is not. (Task 3 test.)
5. **Unchanged documents** — a document with no table and none of the new frontmatter produces exactly today's LaTeX; one with a plain table differs only by the `capt-of` line. (Task 1 and Task 3 tests.)

---

### Task 1: Document language and per-section numbering

**Files:**
- Create: `packages/druckform/src/latex/document-settings.ts`
- Modify: `packages/druckform/src/latex/composer.ts` (head built from settings)
- Modify: `packages/druckform/templates/base/template.yaml` (frontmatter `lang`, `figure-numbering` default `global`, `table-numeric-align`)
- Modify: `packages/druckform/src/commands/lint.ts`, `packages/druckform/src/commands/render.ts`
- Modify: `docker/tectonic-prewarm.tex`, `packages/druckform/tests/integration/prewarm-sync.test.ts`
- Test: `packages/druckform/tests/unit/document-settings.test.ts`, `tests/unit/composer-document.test.ts`, lint/render tests where frontmatter findings are tested today

**Interfaces:**
- Produces:
  ```ts
  export const LANGS: Readonly<Record<string, string>>; // code → babel option
  export interface DocumentSettings {
    babel?: string;                // babel option, when lang is set and valid
    sectionNumbering: boolean;     // figure-numbering === "section"
    errors: string[];              // verbatim messages from Global Constraints
  }
  export function documentSettings(frontmatter: Record<string, string>): DocumentSettings;
  /** Engine core with the babel line inserted when `babel` is set; equals ENGINE_CORE otherwise. */
  export function engineCore(babel?: string): string;
  /** `\counterwithin` lines, or "" for global numbering. */
  export function numberingPreamble(sectionNumbering: boolean): string;
  ```
  `ENGINE_CORE` stays exported from `composer.ts` unchanged (the prewarm test imports it).

- [ ] **Step 1: Failing tests** in `document-settings.test.ts`:
  - `documentSettings({})` → `{ sectionNumbering: false, errors: [] }` with no `babel`.
  - `documentSettings({ lang: "de" }).babel` → `"ngerman"`; each of the six codes maps per Global Constraints.
  - `documentSettings({ lang: "xx" }).errors` → `["unknown lang 'xx' (supported: en, de, fr, es, it, nl)"]`.
  - `documentSettings({ "figure-numbering": "section" }).sectionNumbering` → true; `"global"` → false; `"chapter"` → error `figure-numbering must be 'global' or 'section'`.
  - `engineCore()` === `ENGINE_CORE`; `engineCore("ngerman")` contains `\usepackage[ngerman]{babel}` on the line after `\usepackage{fontspec}` and before `\usepackage{hyperref}`.
  - Composer: a doc with frontmatter `lang: de` + `figure-numbering: section` yields tex containing the babel line and both `\counterwithin` lines before the shell; a doc with neither yields a head equal to `\documentclass{article}\n` + `ENGINE_CORE` exactly as before.
  - Lint on a doc with `lang: xx` → error finding (component `frontmatter`) with the verbatim message; render on the same doc exits with status `error` and the same message, no LaTeX run.
  - Prewarm test: also require every package in `engineCore(opt)` for all six babel options, and require the prewarm file to load babel with all six options (`\usepackage[english,ngerman,french,spanish,italian,dutch]{babel}`).
- [ ] **Step 2: Run** the new/changed tests — Expected: FAIL.
- [ ] **Step 3: Implement.** Composer computes `documentSettings(frontmatter)` (after defaults) and builds `head = \documentclass{…}\n${engineCore(s.babel)}` plus `numberingPreamble(...)` when non-empty; if `errors` is non-empty the composer throws (callers already validated). Lint pushes each error as a frontmatter finding; render reports them like the existing profile error path (`status: "error"`, exit 1) before composing. In the prewarm `.tex`, add the babel line in the engine-core block and typeset one `\selectlanguage{ngerman}` sentence so hyphenation patterns are cached; keep `english` as the last option so the warm document stays English.
- [ ] **Step 4: Run** `pnpm --filter @druckform/core test` — Expected: PASS (no snapshot changes).
- [ ] **Step 5: Commit** `feat: frontmatter lang and figure-numbering`.

### Task 2: Table attribute line and payload

**Files:**
- Create: `packages/druckform/src/latex/table-attrs.ts`
- Modify: `packages/druckform/src/sdk/types.ts` (table `attrs`)
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (`table_open` consumes the following attribute paragraph)
- Test: `packages/druckform/tests/unit/table-attrs.test.ts`, `tests/unit/tokens-to-latex.test.ts`

**Interfaces:**
- Consumes: `parseDirectiveAttributes` (`src/parse/directive-attrs.ts`).
- Produces:
  ```ts
  export interface TableAttrs { caption?: string; id?: string; widths?: number[]; classes: string[] }
  export interface TableAttrProblem { severity: "error" | "warning"; message: string }
  /** Raw `{…}` content (without braces) when `inlineContent`, trimmed, is exactly one brace block; else undefined. */
  export function attrLineContent(inlineContent: string): string | undefined;
  /** Validates raw attributes against the table's column count. `caption` stays raw Markdown here. */
  export function readTableAttrs(raw: string, columns: number): { attrs: TableAttrs; problems: TableAttrProblem[] };
  export function isNumericCell(text: string): boolean; // used by Task 3
  ```
  `BlockElement` table gains `attrs: TableAttrs` (export `TableAttrs` from `sdk/types.ts`; `table-attrs.ts` imports it from there).

- [ ] **Step 1: Failing tests:**
  - `attrLineContent('{caption="X" #t}')` → `'caption="X" #t'`; `'{caption="Set {a,b}"}'` → `'caption="Set {a,b}"'`; `"text {x}"` → undefined; `"{a} {b}"` → undefined (rule: trimmed content starts with `{`, ends with `}`, and the inner content's braces outside quotes are balanced).
  - `readTableAttrs('caption="C" #t widths="1,3" .compact .x', 2)` → attrs `{ caption: "C", id: "t", widths: [1,3], classes: ["compact","x"] }`, no problems.
  - `widths="1,2,3"` with 2 columns → error `widths has 3 values but the table has 2 columns`, `attrs.widths` absent; `widths="1,0"` or `"1,a"` → error `widths must be positive numbers: '1,0'`.
  - `#t` without caption → warning `table id 't' has no caption, so it has no number to reference`; `foo=1` → warning `unknown table attribute 'foo'`.
  - `isNumericCell`: true for `82,0 %`, `1.234`, `-5`, `268 T€`, `12 $`; false for `n/a`, `Alpha`, `v2`, `""`.
  - Emitter (with a test template whose `block:table` records the element): `"| a | b |\n|---|---|\n| 1 | 2 |\n\n{caption=\"*C*\" #t}"` → element `attrs` `{ caption: "\\emph{C}", id: "t", classes: [] }` (caption rendered as inline LaTeX by the same path as cells) and no text output for the attribute line; a plain table → `attrs` `{ classes: [] }`; a second `{x}` paragraph after the first stays text; `{x}` not after a table stays text; the same inside `:::callout` is consumed.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** In `table_open`, after `matchClose`, if `tokens[close+1]` is `paragraph_open` and `attrLineContent(tokens[close+2].content)` is defined, call `readTableAttrs` with `alignments.length`, render the caption via `markdown.parseInline(caption)` and the existing inline renderer, pass `attrs`, and advance past the paragraph's three tokens. `renderTable` takes the attrs. Update any test or fixture that constructs a table `BlockElement` to include `attrs: { classes: [] }`.
- [ ] **Step 4: Run** `pnpm --filter @druckform/core test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(tables): attribute line after a table`.

### Task 3: Base `block:table` renders attributes

**Files:**
- Modify: `packages/druckform/templates/base/components/block-table.ts`
- Modify: `docker/tectonic-prewarm.tex` (`\usepackage{capt-of}` and one `\captionof{table}{Warm}` exercised)
- Test: `packages/druckform/tests/unit/block-components-structured.test.ts` (or wherever `block:table` is tested today)

**Interfaces:**
- Consumes: `TableAttrs`, `isNumericCell` (Task 2) — the component is bundled and cannot import `src/`; inline a copy of `isNumericCell` with a comment pointing at `src/latex/table-attrs.ts`, as `block-image.ts` does for its regex, and add a unit test asserting both agree on the Review Focus 4 inputs.
- Produces: rendered LaTeX only.

- [ ] **Step 1: Failing tests** (render `block:table` directly with an element):
  - `widths: [1,3]` on 2 left-aligned columns → column spec contains `\hsize=0.5\hsize` and `\hsize=1.5\hsize`.
  - `caption: "C", id: "a_b"` → output has `\captionof{table}{C}\label{tab:` + `sanitizeLabelId("a_b")` + `}` before `\begin{tabularx}`, and caption and table share one non-breaking block (e.g. both inside one `minipage`).
  - No caption → output identical to today's (string-equal to the pre-change render of the same element).
  - `classes: ["compact"]` → `\small` and an `\arraystretch` < 1 scoped to the table.
  - `classes: ["numeric"]`, alignments `[null, null, "left"]`, column 1 `["82,0 %", ""]`, column 2 `["Alpha", "1"]`, column 3 `["1","2"]` → column 1 right-aligned, column 2 and 3 unchanged.
  - Same table without the class but `ctx.frontmatter["table-numeric-align"] = "true"` → column 1 right-aligned.
  - Preamble contains `\usepackage{capt-of}`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Format factors with up to 4 significant decimals, trailing zeros trimmed (`0.5`, `1.5`, `1.3333`).
- [ ] **Step 4: Run** `pnpm --filter @druckform/core test` — Expected: PASS; the only snapshot change is the `capt-of` preamble line (state it in the commit body).
- [ ] **Step 5: Commit** `feat(tables): captions, widths, compact and numeric in base`.

### Task 4: `ref kind=tab` and list components

**Files:**
- Modify: `packages/druckform/templates/base/components/ref.ts`
- Create: `packages/druckform/templates/base/components/list-of-figures.component.yaml`, `list-of-tables.component.yaml`
- Modify: `packages/druckform/templates/base/template.yaml` (register both)
- Test: `tests/unit/token-ref.test.ts` or the existing ref test, a composer test

- [ ] **Step 1: Failing tests:** `:ref[a_b]{kind=tab}` → `\ref{tab:<sanitizeLabelId("a_b")>}`; `::list-of-figures` → `\listoffigures`; `::list-of-tables` → `\listoftables`; `kind=nope` still rejected.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** (declarative leaves like `pagebreak.component.yaml`, with description and example).
- [ ] **Step 4: Run** the full suite — Expected: PASS.
- [ ] **Step 5: Commit** `feat: ref kind=tab, list-of-figures and list-of-tables`.

### Task 5: Table findings in lint and render

**Files:**
- Create: `packages/druckform/src/parse/table-findings.ts`
- Modify: `packages/druckform/src/commands/lint.ts`, `packages/druckform/src/commands/render.ts` (next to `linkFindings`, on the same visible tree)
- Test: `packages/druckform/tests/unit/table-findings.test.ts`, one lint integration assertion

**Interfaces:**
- Consumes: `attrLineContent`, `readTableAttrs` (Task 2); `walkInline` (`src/parse/inline-walk.ts`) for `:ref` directives; `isTodoDirective(meta.name, components, "ref")` to recognise `ref` and its aliases as `link-findings.ts` does.
- Produces: `export function tableFindings(visibleDoc: ParsedDocument, components?: ComponentMap): Finding[]` (component `table` for attribute problems, `ref` for unresolved refs).

- [ ] **Step 1: Failing tests:**
  - Root file `/d/index.md`, table with 2 columns at lines 3–5, attribute line on line 7 `{widths="1,2,3"}` → error `widths has 3 values but the table has 2 columns` with `line: 7`, `file: "index.md"`.
  - Same in an included `/d/sub/b.md` → `file: "sub/b.md"` and b.md's line.
  - `#t` without caption → warning; `foo=1` → warning, both at the attribute line.
  - `:ref[t]{kind=tab}` with a captioned table `#t` anywhere in the visible tree (other file included) → no finding; `:ref[zz]{kind=tab}` → warning `unresolved table reference: zz` at the ref's line; a table `#h` only inside `:::internal` with profile client (pass the filtered tree) and `:ref[h]{kind=tab}` → warning.
  - `druck lint` on a fixture with a widths mismatch exits non-zero and prints `file:line`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** For each text node, `markdown.parse(node.content)`; for each `table_open`, count header cells, then check the paragraph after `table_close`; line = `node.sourceLine + paragraph.map[0]`; recurse into component blocks. Ids count when the table has an id (with or without caption).
- [ ] **Step 4: Run** the full suite — Expected: PASS.
- [ ] **Step 5: Commit** `feat(lint): report table attribute problems and unresolved table refs`.

### Task 6: Docs, release notes, real-PDF check

**Files:**
- Modify: `docs/authoring.md`, `docs/extending-druckform.md`, `claude-plugin/skills/druckform/SKILL.md`, `claude-plugin/skills/druckform-authoring/SKILL.md`
- Create: `.changeset/tables-language-numbering.md` (minor for `@druckform/core`; sections: **Breaking changes** first, then Features)
- Create: `packages/druckform/tests/fixtures/documents/tables/index.md` (fixture used for the real render)

- [ ] **Step 1:** Write the docs: attribute line syntax and keys, `.compact`/`.numeric`, `table-numeric-align`, `lang` with the six codes, `figure-numbering`, list components, `kind=tab`, the `attrs` payload for override authors (and that a template loading babel/polyglossia itself conflicts with `lang`).
- [ ] **Step 2:** Changeset: Breaking changes — a `{…}` paragraph directly after a table is now read as table attributes and no longer printed. Then the features.
- [ ] **Step 3:** Fixture with `lang: de`, `figure-numbering: section`, `::list-of-figures`, `::list-of-tables`, two sections each with a figure and a captioned table (`widths`, `.compact`, `.numeric`), `:ref{kind=tab}`, and a consulting `::appendix` section with one figure (render with `--template consulting`).
- [ ] **Step 4: Real render:** `node packages/druckform/dist/cli.js render packages/druckform/tests/fixtures/documents/tables/index.md --template consulting -o <scratch>/tables.pdf`, then `pdftotext` it. Expected: "Abbildungsverzeichnis", "Tabellenverzeichnis", "Tabelle 1.1", "Abbildung 2.1", "Abbildung A.1", the ref prints the table number, no `??`.
- [ ] **Step 5:** `pnpm biome check .`, `pnpm -w build`, full core and mcp test suites — Expected: all pass.
- [ ] **Step 6: Commit** `docs: tables, document language, per-section numbering`.
