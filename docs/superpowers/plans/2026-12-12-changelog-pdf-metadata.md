# Changelog component and PDF metadata Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Frontmatter values kept as written plus a structured view for components, a `::changelog` component fed from a `changelog:` frontmatter list, and PDF Info metadata from frontmatter.

**Architecture:** `extractFrontmatter` parses with js-yaml's FAILSAFE schema and returns both the existing string map and a new `frontmatterData` tree; the composer threads it into `RenderCtx.frontmatterData`. The composer head gains a `\hypersetup{…}` built from frontmatter. A new base leaf component renders the changelog; `changelogFindings` reports problems in lint and stops render on errors, like the existing frontmatter-settings errors.

**Tech Stack:** TypeScript, js-yaml, zod, vitest, LaTeX (hyperref, booktabs, tabularx, xltabular) via tectonic.

**Spec:** `docs/superpowers/specs/2026-12-12-changelog-pdf-metadata-design.md`

## Global Constraints

- All paths below are relative to `packages/druckform/` unless they start with `docs/`, `docker/`, `claude-plugin/` or `.changeset/` (repo root).
- `ctx.frontmatter` keeps the type `Record<string, string>`; no existing template may need changes.
- `FrontmatterValue = string | FrontmatterValue[] | { [key: string]: FrontmatterValue }`, exported from the SDK (`src/index.ts`) together with the existing types.
- Booleans: exactly `true`/`True`/`TRUE` → `"true"`, `false`/`False`/`FALSE` → `"false"`. Absent: no value, `null`/`Null`/`NULL`, `~`.
- Scalar lists join with `", "` into the string map.
- Changelog entry keys: `version`, `date`, `change`, `author`. Required: `version`, `change`.
- Heading table (lang → Version/Date/Change/Author): en Version/Date/Change/Author · de Version/Datum/Änderung/Autor · fr Version/Date/Modification/Auteur · es Versión/Fecha/Cambio/Autor · it Versione/Data/Modifica/Autore · nl Versie/Datum/Wijziging/Auteur; unset `lang` → en.
- Metadata: `title`→`pdftitle`, `author`→`pdfauthor`, `subtitle`→`pdfsubject`, `keywords`→`pdfkeywords`, valid `lang`→`pdflang` (code as written).
- No PDF/A, no XMP.
- Never put the origin of these feature requests (clients, client templates) into any repo file or commit message.
- MCP (`packages/druckform-mcp`) must build and pass its tests; no MCP feature work.
- Before every commit: `pnpm biome check .` and `pnpm -w build` from the repo root, both clean. Stage files by explicit path only; never stage `docs/comments.md` or anything under `packages/druckform-mcp/tests/fixtures/` that you did not create.
- Full core suite: `pnpm --filter @druckform/core test` (the script sets the memory limit).

## Review Focus

1. **Metadata with TeX specials and non-ASCII** (`title: R&D – 100% "Ü"`, `author: Müller, J.`): the PDF Info shows the literal text and LaTeX does not fail. Pinned in Task 2.
2. **Existing frontmatter checks after the FAILSAFE switch** (`toc: True`, `cover: true`, `xref-page: TRUE`, `profile:` empty): behave exactly as before. Pinned in Task 1.
3. **`::changelog` inside a callout/pull quote**: renders non-breaking without a LaTeX error. Pinned in Task 4 (unit test on the emitted fallback branch, plus the render fixture).
4. **Changelog cells with `&`, `%`, `_`, `#` and a multi-line `change`** (YAML `|` block): escaped, newline becomes a space. Pinned in Task 4.
5. **Number- and date-like values** (`version: 1.10`, `date: 2026-12-11` unquoted): arrive as `"1.10"` and `"2026-12-11"` in both views and in `{{fm.…}}`. Pinned in Task 1.

---

### Task 1: Frontmatter parsing and `ctx.frontmatterData`

**Files:**
- Modify: `src/parse/frontmatter.ts`, `src/parse/parser.ts`, `src/sdk/types.ts`, `src/index.ts`, `src/latex/composer.ts`, `src/commands/doctor.ts`, `tests/helpers/render-component.ts`, any other `RenderCtx` literal `pnpm -w build` reports
- Test: `tests/unit/frontmatter-verbatim.test.ts` (new); existing `tests/unit/frontmatter-*.test.ts` must stay green

**Interfaces:**
- Produces:
  - `export type FrontmatterValue` (types.ts, exported from `src/index.ts`)
  - `extractFrontmatter(lines: string[]): { frontmatter: Record<string, string>; frontmatterData: Record<string, FrontmatterValue>; bodyStart: number }`
  - `ParsedDocument.frontmatterData?: Record<string, FrontmatterValue>` — optional, so the many test literals of `ParsedDocument` keep compiling; readers use `doc.frontmatterData ?? {}`
  - `applyFrontmatterDataDefaults(spec: FrontmatterSpec | undefined, values: Record<string, FrontmatterValue>): Record<string, FrontmatterValue>` in frontmatter.ts (defaults fill absent keys only)
  - `RenderCtx.frontmatterData: Record<string, FrontmatterValue>` (required)

- [ ] **Step 1: Write the failing tests** in `tests/unit/frontmatter-verbatim.test.ts`, each calling `extractFrontmatter(src.split("\n"))`:
  - `"keeps scalars as written"`: `version: 1.0`, `v2: 1.10`, `date: 2026-12-11`, `n: 0x1F` → `frontmatter` equals `{ version: "1.0", v2: "1.10", date: "2026-12-11", n: "0x1F" }`, and `frontmatterData` has the same entries.
  - `"normalises booleans"`: `a: True`, `b: TRUE`, `c: true`, `d: False`, `e: yes` → `"true"`, `"true"`, `"true"`, `"false"`, `"yes"`.
  - `"drops empty and null values"`: `a:`, `b: null`, `c: ~`, `d: NULL` → neither view has `a`–`d`.
  - `"joins scalar lists in the string map"`: `keywords: [a, b]` → `frontmatter.keywords === "a, b"`, `frontmatterData.keywords` equals `["a", "b"]`.
  - `"keeps lists of maps only in the data view"`: a `changelog:` list with two maps (`version: 1.0` unquoted, `change: x`, second with `date: 2026-12-11`) → `"changelog" in frontmatter` is false; `frontmatterData.changelog` equals `[{ version: "1.0", change: "x" }, { version: "1.1", date: "2026-12-11", change: "y" }]`.
  - `"removes nulls inside lists and maps"`: `l: [a, null, b]`, `m: { x: ~, y: z }` → `["a", "b"]` and `{ y: "z" }`.
  - `"applies template defaults to the data view"`: `applyFrontmatterDataDefaults({ toc: { default: "false" } }, { title: "T" })` equals `{ toc: "false", title: "T" }`, and a present key wins.
  - `"composer passes frontmatterData into the render context"`: compose a minimal document through the existing composer test pattern (see `tests/unit/frontmatter-context.test.ts`) with a component that captures `ctx`; assert `ctx.frontmatterData.changelog` is the parsed list and `ctx.frontmatterData.toc === "false"` (default applied).

- [ ] **Step 2: Run, verify they fail**
  Run: `cd packages/druckform && pnpm vitest run tests/unit/frontmatter-verbatim.test.ts`
  Expected: FAIL (`1.0` arrives as `"1"`, `frontmatterData` undefined).

- [ ] **Step 3: Implement.** In `extractFrontmatter`: `yaml.load(…, { schema: yaml.FAILSAFE_SCHEMA })`; one recursive normaliser applies the boolean and null rules to the whole tree; the string map takes normalised scalars and all-scalar lists joined with `", "`. Set `frontmatterData` in `parseDocument` and `parseMarkdownString`. In the composer, build `frontmatterData` with `applyFrontmatterDataDefaults(template.frontmatter, doc.frontmatterData ?? {})` and add it to `baseCtx`. Fill `frontmatterData: {}` in `doctor.ts` ctx literals and in `testCtx`. Add JSDoc on `RenderCtx.frontmatterData` next to `frontmatter`.

- [ ] **Step 4: Run tests**
  Run: `pnpm vitest run tests/unit/frontmatter-verbatim.test.ts tests/unit/frontmatter-context.test.ts tests/unit/frontmatter-schema.test.ts tests/integration/document-shell-frontmatter.test.ts`
  Expected: PASS. Then the full core suite and `pnpm --filter @druckform/mcp test`: PASS.

- [ ] **Step 5: Commit**
  `git commit -m "feat(frontmatter): keep values as written; structured ctx.frontmatterData"` (with every touched file staged by path).

---

### Task 2: PDF metadata

**Files:**
- Modify: `src/latex/document-settings.ts`, `src/latex/composer.ts`, `src/sdk/types.ts` (`FrontmatterSpec` type union), `templates/base/template.yaml`
- Test: `tests/unit/pdf-metadata.test.ts` (new)

**Interfaces:**
- Consumes: string map from Task 1 (`keywords` already joined).
- Produces: `pdfMetadata(frontmatter: Record<string, string>): string` in `document-settings.ts` — returns `""` when no key is set, else one `\hypersetup{…}` line.

- [ ] **Step 1: Write the failing tests** in `tests/unit/pdf-metadata.test.ts`:
  - `"maps every key"`: `{ title: "T", author: "A", subtitle: "S", keywords: "a, b", lang: "de" }` → output contains `pdftitle={T}`, `pdfauthor={A}`, `pdfsubject={S}`, `pdfkeywords={a, b}`, `pdflang={de}` and starts with `\hypersetup{`.
  - `"emits nothing without keys"`: `pdfMetadata({ toc: "false" }) === ""`.
  - `"omits an invalid lang"`: `{ title: "T", lang: "xx" }` → no `pdflang`.
  - `"escapes TeX specials"`: `{ title: "R&D 100% #1 a_b" }` → contains `pdftitle={R\&D 100\% \#1 a\_b}` (whatever `escapeTeX` gives; assert equality with `escapeTeX(input)` inside the braces).
  - `"composer head carries the metadata after the engine core"`: compose a document with `title: T`; the tex has `\usepackage{hyperref}` before `\hypersetup{pdftitle={T}}`, and the `\hypersetup` line comes before the style preamble.

- [ ] **Step 2: Run, verify they fail**
  Run: `pnpm vitest run tests/unit/pdf-metadata.test.ts`
  Expected: FAIL (`pdfMetadata` not exported).

- [ ] **Step 3: Implement** `pdfMetadata` (only set, non-empty keys; `pdflang` only when `Object.hasOwn(LANGS, lang)`; values through `escapeTeX`) and append it to the composer `head` after the numbering preamble when non-empty. In `template.yaml` add `keywords` and `version` (`type: string`) and `changelog` (`type: list`) to the base frontmatter; widen `FrontmatterSpec`'s `type` to `"string" | "list"`, and fix anything that branches on it.

- [ ] **Step 4: Verify**
  Run: `pnpm vitest run tests/unit/pdf-metadata.test.ts` → PASS; full core suite → PASS.
  Then render by hand once: a scratch document with `title: R&D – 100% "Ü"`, `author: Müller, J.`, `subtitle: S`, `keywords: [a, b]`, `lang: de` via `node dist/cli.js render <file>` (after `pnpm -w build`); `pdfinfo <pdf>` shows those exact Title/Author/Subject/Keywords. Record the output in the report.

- [ ] **Step 5: Commit** `feat(pdf): set PDF title, author, subject, keywords and language from frontmatter`

---

### Task 3: Changelog findings in lint and render

**Files:**
- Create: `src/parse/changelog-findings.ts`, `tests/unit/changelog-findings.test.ts`, `tests/fixtures/documents/bad-changelog.md`
- Modify: `src/commands/lint.ts`, `src/commands/render.ts`, `tests/integration/lint.test.ts`, `tests/integration/render.test.ts`

**Interfaces:**
- Consumes: `ParsedDocument.frontmatterData` (Task 1).
- Produces: `changelogFindings(visibleDoc: ParsedDocument): Finding[]`, component `"changelog"`.

- [ ] **Step 1: Write the failing unit tests**, building docs with `parseMarkdownString`:
  - not a list (`changelog: x`) → one error `changelog must be a list of entries`.
  - entry 2 is a string → error naming `changelog entry 2`.
  - entry 2 `{ version: "1.0" }` without change → error `changelog entry 2 (1.0) has no 'change'`.
  - entry 1 without version → error `changelog entry 1 has no 'version'`.
  - `change` given as a map → error (not a string).
  - unknown key `reviewer` → one warning naming `reviewer` and the entry.
  - body uses `::changelog` and no `changelog` key → warning; same with `changelog: []`.
  - a valid list and no `::changelog` → `[]`; valid list with `::changelog` → `[]`.
  - `::changelog` inside a hidden `:::internal` block is not counted (call with nodes already filtered, as lint does).

- [ ] **Step 2: Run, verify they fail**
  Run: `pnpm vitest run tests/unit/changelog-findings.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement** `changelogFindings`. Detect use by walking the nodes recursively for `block.name === "changelog"`. Wire it into lint next to `tableFindings` (all findings), and into render right after the `settingsErrors` block: if any finding has severity error, emit the same error contract shape with `summary` = first error message and `findings` = the error findings, then `process.exit(1)`; warnings join the post-render `gate` list.

- [ ] **Step 4: Integration tests**: `lint` on `bad-changelog.md` (an entry without `change`) → contract `ok: false` with the changelog error; `render` on it → error contract, tectonic mock not called. Run both files and the full core suite → PASS.

- [ ] **Step 5: Commit** `feat(changelog): lint and render report malformed changelog frontmatter`

---

### Task 4: `::changelog` component

**Files:**
- Create: `templates/base/components/changelog.ts`, `tests/unit/changelog-component.test.ts`, `tests/fixtures/documents/changelog/index.md`
- Modify: `templates/base/template.yaml` (register after `metadata`), `docker/tectonic-prewarm.tex`

**Interfaces:**
- Consumes: `ctx.frontmatterData.changelog`, `ctx.frontmatter.lang`.
- Produces: component `changelog` — leaf, `acceptsChildren: false`, schema `z.object({ version: z.string().optional(), date: …, change: …, author: … })` (heading overrides), example `"::changelog"`.

- [ ] **Step 1: Write the failing tests** with `renderComponent("templates/base/components/changelog.ts", params, { ctx: { frontmatterData, frontmatter } })`:
  - two entries without author → output contains `Version & Date & Change \\` and both rows; no `Author`.
  - one entry with author → header has `& Author \\`, an entry without author gets an empty cell.
  - `lang: "de"` → `Version & Datum & Änderung`; `lang: "es"` → `Versión & Fecha & Cambio`.
  - `{ change: "Beschreibung" }` param with `lang: "de"` → `Version & Datum & Beschreibung`.
  - escaping: change `"R&D 100% a_b #1"` → contains `escapeTeX` of it; change `"line one\nline two"` → `line one line two`.
  - no `changelog` key → `""`; `[]` → `""`; non-map entries are skipped without throwing.
  - output contains both a non-breaking branch (`tabularx`) and a breaking branch (`xltabular`) selected by a box check, and the breaking branch repeats the header (`\endhead`); no `\caption`.

- [ ] **Step 2: Run, verify they fail**
  Run: `pnpm vitest run tests/unit/changelog-component.test.ts` → FAIL (file missing).

- [ ] **Step 3: Implement.** Preamble stands alone: `\usepackage{booktabs}`, `\usepackage{tabularx}`, `\usepackage{xltabular}`. Column spec `@{}llX@{}` (plus `l` for author). Box check: prior art is `\druckTableCheck` in `block-table.ts` on branch `landscape-long-tables` (`git show landscape-long-tables:packages/druckform/templates/base/components/block-table.ts`); do not depend on that macro (it lives in `block:table`'s preamble and templates may override `block:table`) — define the component's own check under a `\druckChangelog…` name, covering `\ifinner` and `\if@inlabel`. Add `xltabular` and a small warm `::changelog`-shaped table to `docker/tectonic-prewarm.tex` so the prewarm-sync test passes. Register in `template.yaml`.

- [ ] **Step 4: Verify**
  Run: the unit file, `tests/integration/prewarm-sync.test.ts`, full core suite → PASS.
  Create the render fixture `tests/fixtures/documents/changelog/index.md`: `lang: de`, all metadata keys, a `changelog` of ~45 entries so the table crosses a page, one entry with `&`, `%`, `_` and a multi-line `change`, one entry with an author; body with `::changelog` at top level and once inside `:::note`. Render it by hand (`node dist/cli.js render …`): exit 0, the table breaks with a repeated header, the callout copy renders on one page, `pdfinfo` shows Title/Author/Subject/Keywords. Record the checks in the report.

- [ ] **Step 5: Commit** `feat(changelog): ::changelog renders the frontmatter version history`

---

### Task 5: Docs, skills, release notes

**Files:**
- Modify: `docs/authoring.md`, `docs/extending-druckform.md`, `docs/examples-gallery.md`, `tests/integration/examples-gallery-drift.test.ts` (`HEADINGS` gains `changelog: "## changelog"`), `claude-plugin/skills/druckform/SKILL.md`, `claude-plugin/skills/druckform-authoring/SKILL.md`
- Create: `.changeset/changelog-pdf-metadata.md`

- [ ] **Step 1:** Add `changelog` to `HEADINGS`; run `pnpm vitest run tests/integration/examples-gallery-drift.test.ts` → FAIL (gallery section missing).
- [ ] **Step 2:** Write the docs:
  - authoring: frontmatter values kept as written; lists; the metadata mapping table; `changelog:` with a YAML example and `::changelog`, heading overrides, the lint checks.
  - extending: `ctx.frontmatterData` / `FrontmatterValue`, and that templates can override metadata with their own `\hypersetup`.
  - gallery: `## changelog` with the resolved example.
  - both skills: one bullet each for `::changelog` and PDF metadata.
  - changeset: `"@druckform/core": minor`; **Breaking changes** first, exactly the list in spec §6 (verbatim scalars incl. `1.0`/dates, `True`/`TRUE`, scalar lists now joined); then **New**: `::changelog`, PDF metadata, `ctx.frontmatterData`. Generic wording, no origin of the request.
- [ ] **Step 3:** Drift test and full core suite → PASS; `pnpm biome check .`, `pnpm -w build` clean.
- [ ] **Step 4: Commit** `docs: changelog component, PDF metadata, structured frontmatter`
