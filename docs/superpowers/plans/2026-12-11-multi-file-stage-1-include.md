# Multi-file Documents, Stage 1 (File-aware Tree and Include) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `druck render index.md` assembles a document from included Markdown files, strips HTML comments, and reports every finding as `file:line`.

**Architecture:** The line-based parser becomes file-aware: it strips HTML comments with a line map, follows `::include` and Obsidian embeds recursively, and splices each included file's nodes into a transparent reserved `include` container. Every node records `sourceFile`; the composer, lint, error mapper and image resolution read it.

**Tech Stack:** TypeScript, vitest, markdown-it, yargs; package `packages/druckform`.

**Spec:** `docs/superpowers/specs/2026-12-11-multi-file-documents-design.md` (section "Stage 1"; plus "Lint exit status" from Stage 2, pulled forward — see Global Constraints).

## Global Constraints

- Public repo: commits, changeset, docs and comments carry generic motivation only — no client, report or third-party template names.
- No new LaTeX packages. No new npm dependencies.
- Contracts stay `schemaVersion: "1"`; new fields are optional/additive.
- `Finding.file` is the path **relative to the root document's directory** (`chapters/04.md`); `sourceFile` on nodes is absolute.
- A single-file document without includes and without HTML comments produces byte-identical `.tex` to today.
- Include limits: depth > 10 is an error; cycle is an error; missing file is an error; same file twice is a **warning** (both copies render); included frontmatter is stripped with a **warning**.
- **Pulled forward from Stage 2:** `druck lint` fails only on findings with `severity: "error"`; `--strict` makes warnings fail too. Needed now because Stage 1 introduces warnings.
- The MCP package (`packages/druckform-mcp`) is out of scope; it must still build and its tests pass.
- Run from `packages/druckform`: `pnpm vitest run <path>`. Before each commit that touches `src/`: `pnpm biome check src tests`. Final task: `pnpm -w build` and `pnpm -w test` from the repo root.

## Review Focus

1. **Directive syntax inside fenced code** — documentation showing ```` ```\n::include[x.md]\n``` ```` or `![[x]]` inside a code fence must stay text, not be expanded. Pinned in Task 3 and Task 4.
2. **Comment inside a paragraph spanning lines** — `foo <!--\nnote\n--> bar\nbaz` must stay one paragraph and later lines keep their true source line. Pinned in Task 1.
3. **Include path with subfolder + image** — `appendix/a.md` with `![](img/x.png)` resolves `appendix/img/x.png` against `--assets`; root-file images unchanged. Pinned in Task 5.
4. **Parse error surfaces as a contract, not a stack trace** — missing include in `render --json` and `lint --json` yields a finding with `file`/`line`, exit 1. Pinned in Task 6.
5. **Nested shift** — `index` includes `a.md{shift=1}` which includes `b.md{shift=1}`: `b`'s `#` becomes `###`. Pinned in Task 3.

---

### Task 1: HTML comment stripping with a line map

**Files:**
- Create: `packages/druckform/src/parse/comments.ts`
- Modify: `packages/druckform/src/parse/parser.ts`
- Test: `packages/druckform/tests/unit/parse-comments.test.ts`, `packages/druckform/tests/unit/parser.test.ts`

**Interfaces:**
- Produces: `export function stripHtmlComments(src: string): { text: string; lineMap: number[] }` — `lineMap[i]` is the 1-based original line of output line `i` (0-based index).
- Produces (parser, internal): `parseLines` assigns `sourceLine` through `lineMap`.

Rules (from spec): remove `<!-- … -->` everywhere except inside fenced code (lines between ```` ``` ````/`~~~` fences), inline code spans (backtick runs on one line), and `:::raw` … `:::` bodies. A comment that occupies whole line(s) on its own turns those lines into empty lines (line count unchanged; matches CommonMark, where such a comment is its own block). A comment that shares a line with other text is removed and the lines it spanned are joined (no blank line left), recorded in `lineMap`. An unterminated `<!--` is left as text.

- [ ] **Step 1: Write failing tests** in `parse-comments.test.ts`:
  - `"a <!-- x --> b"` → text `"a  b"`, lineMap `[1]`.
  - `"p\n<!-- c -->\nq"` → text `"p\n\nq"`, lineMap `[1,2,3]`.
  - `"p\n<!--\nmulti\n-->\nq"` → text `"p\n\n\n\nq"` (whole-line block), lineMap `[1,2,3,4,5]`.
  - `"foo <!--\nnote\n--> bar\nbaz"` → text `"foo  bar\nbaz"`, lineMap `[1,4]`.
  - fenced: ```` "```\n<!-- keep -->\n```" ```` unchanged.
  - inline code: ``"`<!-- keep -->`"`` unchanged.
  - raw: `":::raw{format=latex}\n<!-- keep -->\n:::"` unchanged.
  - unterminated `"a <!-- b"` unchanged.
- [ ] **Step 2:** In `parser.test.ts` add: `parseMarkdownString("Line1\n<!-- c\nc -->\n:::box\nBody\n:::")` → component `sourceLine === 4`; `parseMarkdownString("foo <!--\nn\n--> bar\nbaz\n:::box\nB\n:::")` → one text node with content `"foo  bar\nbaz"` and component `sourceLine === 5`.
- [ ] **Step 3: Run** `pnpm vitest run tests/unit/parse-comments.test.ts tests/unit/parser.test.ts` — FAIL (module missing / comment rendered as text).
- [ ] **Step 4: Implement** `stripHtmlComments`; in `parseMarkdownString`, strip first, then split lines; `extractFrontmatter` and `parseLines` work on the stripped lines and map every `sourceLine` through `lineMap` (`lineMap[i] ?? i + 1`).
- [ ] **Step 5: Run** the two files, then `pnpm vitest run` — all PASS.
- [ ] **Step 6: Commit** `feat(parse): strip HTML comments before parsing, keeping source lines true`.

---

### Task 2: File-aware types, DocumentError, findings with `file`

**Files:**
- Modify: `packages/druckform/src/sdk/types.ts` (`Finding`, `ASTNode`, `ComponentBlock`, `ParsedDocument`, `SourceMapEntry`, `RenderContract`)
- Create: `packages/druckform/src/parse/document-error.ts`
- Modify: `packages/druckform/src/parse/parser.ts`
- Test: `packages/druckform/tests/unit/parser.test.ts`

**Interfaces:**
- Produces:
  - `Finding.file?: string` (relative to root dir).
  - text node `sourceFile?: string`; `ComponentBlock.sourceFile?: string` (absolute; absent for string input).
  - `ParsedDocument.rootFile?: string`, `files: string[]` (absolute, unique, root first), `findings: Finding[]`.
  - `SourceMapEntry.sourceFile?: string`; `RenderContract.warnings?: Finding[]`.
  - `export class DocumentError extends Error { constructor(message: string, readonly file?: string, readonly line?: number) }` and `export function documentErrorToFinding(e: DocumentError): Finding` → `{ severity: "error", component: "document", message, file, line }`.
  - `parseDocument(filePath)` sets `rootFile` (absolute), `files: [rootFile]`, `sourceFile` on every node; `parseMarkdownString(content)` sets `files: []`, `findings: []`.

- [ ] **Step 1: Failing tests:** `parseDocument(<fixture documents/valid.md>)` → `rootFile` absolute and equal to the fixture path; every top-level node has `sourceFile === rootFile`; `files` equals `[rootFile]`; `findings` equals `[]`. `parseMarkdownString("x").files` equals `[]`.
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/parser.test.ts` — FAIL.
- [ ] **Step 3: Implement** types and parser plumbing (thread `file` through `parseLines`). `DocumentError` module as above.
- [ ] **Step 4: Run** parser tests, then `pnpm vitest run` and `pnpm -w build` (repo root) — PASS (tsc catches every consumer of the changed types).
- [ ] **Step 5: Commit** `feat(parse): nodes record their source file; DocumentError`.

---

### Task 3: `::include` expansion

**Files:**
- Create: `packages/druckform/src/parse/include.ts` (path resolution, cycle/depth/missing/duplicate checks, heading shift, setext detection)
- Modify: `packages/druckform/src/parse/parser.ts`
- Create fixtures: `packages/druckform/tests/fixtures/documents/multi/` — `index.md` (frontmatter `title: Multi`, then `::include[01-intro.md]`, `::include[02-body.md]{shift=1}`, `::include[appendix/a.md]`), `01-intro.md` (`# Intro` + text), `02-body.md` (frontmatter `title: ignored` + `# Body` + `::include[02b-nested.md]{shift=1}`), `02b-nested.md` (`# Nested`), `appendix/a.md` (`# Appendix` + `![](img/x.png)`), `appendix/img/x.png` (any tiny PNG), `cycle-a.md`/`cycle-b.md` (include each other), `missing.md` (`::include[nope.md]`), `twice.md` (includes `01-intro.md` twice), `setext.md` (includes `setext-child.md{shift=1}` whose content is `Title\n=====`), `fenced.md` (a ```` ``` ```` fence containing `::include[01-intro.md]`). The depth test generates a chain of 12 files `d0.md`…`d11.md`, each including the next, into a tmp dir (not committed).
- Test: `packages/druckform/tests/unit/parse-include.test.ts`

**Interfaces:**
- Consumes: Task 2 types, `DocumentError`.
- Produces: reserved block `{ name: "include", form: "leaf", params, children, sourceLine, sourceFile }`; `export const RESERVED_DIRECTIVES = new Set(["raw", "include"])` in `parser.ts` (Stage 2 adds `internal`, `draft`).

- [ ] **Step 1: Failing tests** in `parse-include.test.ts` (all via `parseDocument`):
  - `multi/index.md`: top-level nodes are three `include` blocks in order; their children's text contains `# Intro`, `## Body`, `# Appendix`; the nested include's text contains `### Nested` (shifts add up); `files` = `[index, 01-intro, 02-body, 02b-nested, appendix/a]` absolute in that order; each child node's `sourceFile` is its own file and `sourceLine` its own line.
  - included frontmatter: `findings` contains exactly one warning `{ severity: "warning", component: "include", file: "index.md", line: <line of ::include[02-body.md] in index.md> }` with message matching `/frontmatter of 02-body\.md ignored/`; no node text contains `title: ignored`.
  - `missing.md` → throws `DocumentError` with message `/include: nope\.md not found \(from missing\.md:\d+\)/`, `file === "missing.md"`.
  - `cycle-a.md` → throws `/include cycle: cycle-a\.md → cycle-b\.md → cycle-a\.md/`.
  - depth: tmp chain d0…d10 → throws `/include depth exceeds 10/`.
  - `twice.md` → no throw; `findings` has one warning `/01-intro\.md is included more than once/`; `files` lists `01-intro.md` once; both copies present as children.
  - `setext.md` → one warning `/setext heading .* not shifted/` with `file: "setext-child.md"`.
  - `fenced.md` → no `include` block; the fence text is preserved verbatim.
  - `parseMarkdownString("::include[x.md]")` → throws `/include requires a document file/`.
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/parse-include.test.ts` — FAIL.
- [ ] **Step 3: Implement.** In `parseLines`, track fenced-code state (```` ``` ````/`~~~` open/close) **for include detection only** (other directives keep today's behaviour). A leaf `::include[path]{…}` outside a fence: resolve `path.resolve(dirname(currentFile), path)`; check stack (cycle), depth (stack length > 10), existence; read, strip comments (Task 1), strip frontmatter (warning if present), apply heading shift = inherited shift + `Number(params.shift ?? 0)` to ATX headings outside fences, clamp 1…6; detect setext underlines (`^=+\s*$` or `^-+\s*$` directly after a non-blank, non-heading text line) when total shift ≠ 0 → warning; parse recursively; push the `include` block. Record `files` (unique) and duplicate warning. Finding `file` values are relative to the root file's directory.
- [ ] **Step 4: Run** the include tests, then `pnpm vitest run` — PASS.
- [ ] **Step 5: Commit** `feat(parse): ::include assembles a document from several files`.

---

### Task 4: Obsidian embed forms

**Files:**
- Modify: `packages/druckform/src/parse/parser.ts`
- Create fixtures: `packages/druckform/tests/fixtures/documents/multi/obsidian-wiki.md` (`![[01-intro]]`), `obsidian-md.md` (`![[01-intro.md]]`), `obsidian-img.md` (`![](01-intro.md)`), `obsidian-inline.md` (`See ![[01-intro]] here.` and `![](pic.png)`), `obsidian-fenced.md` (`![[01-intro]]` inside a fence)
- Test: `packages/druckform/tests/unit/parse-include.test.ts`

**Interfaces:**
- Consumes: Task 3's include expansion function.

- [ ] **Step 1: Failing tests:** for `obsidian-wiki.md`, `obsidian-md.md`, `obsidian-img.md`, the parsed `nodes` (ignoring `sourceLine`/`sourceFile`) equal those of a document containing `::include[01-intro.md]` (build that in a tmp file next to the fixtures or compare `children` text + block name/params). `obsidian-inline.md` and `obsidian-fenced.md` produce no `include` block and keep the text.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement:** a line matching `^!\[\[([^\]|#]+)\]\]\s*$` (append `.md` when the name has no extension) or `^!\[[^\]]*\]\(([^)\s]+\.md)\)\s*$`, outside a fence, whose previous line is blank / start of document / a container opener and whose next line is blank / end / a `:::` closer, is treated as `::include[<target>]`.
- [ ] **Step 4: Run** tests and full suite — PASS.
- [ ] **Step 5: Commit** `feat(parse): Obsidian embeds of Markdown files include them`.

---

### Task 5: Composer, diagrams, images and the error map follow the file

**Files:**
- Modify: `packages/druckform/src/latex/composer.ts`, `src/latex/tokens-to-latex.ts` (`EmitOpts`, image case), `src/latex/error-mapper.ts`, `src/commands/doctor.ts`
- Test: `packages/druckform/tests/unit/composer-include.test.ts`, `tests/unit/error-mapper.test.ts`, `tests/integration/doctor.test.ts`
- Create fixture: `packages/druckform/tests/fixtures/templates/reservedinclude/` (`extends: base`, a component file `components/include.component.yaml`)

**Interfaces:**
- Consumes: Task 2/3 types.
- Produces: `EmitOpts.sourceFile?: string`, `EmitOpts.rootDir?: string`; `mapErrors(log: string, sourceMap: SourceMap, rootDir?: string): Finding[]` (fills `file` relative to `rootDir` from `entry.sourceFile`).

- [ ] **Step 1: Failing tests:**
  - composer: `composeDocument(parseDocument(multi/index.md), base, …)` → tex contains `\section{Intro}`, `\subsection{Body}`, `\subsubsection{Nested}`, `\section{Appendix}` in that order; the image `\includegraphics` path ends with `appendix/img/x.png` (assets root = `multi/`); `sourceMap` has an entry with `sourceFile` ending `02b-nested.md`.
  - composer: a root-file image `![](pic.png)` still resolves to `<assets>/pic.png` (unchanged).
  - composer: single-file `valid.md` tex is identical to the output of `main` (snapshot the string before implementing: write the expected tex to the test via `toMatchSnapshot` in Step 1 so the snapshot is taken from current behaviour).
  - error-mapper: log `! Undefined control sequence.\nl.<N> \foo` with a sourceMap entry `{ componentName: "text", sourceLine: 3, sourceFile: "/r/chapters/b.md" }` and `rootDir "/r"` → finding `{ file: "chapters/b.md", line: 3 }`.
  - doctor: `doctorCommand("reservedinclude", true)` → error finding `/'include' is a reserved directive name/`.
- [ ] **Step 2: Run** — FAIL (except the snapshot, which records today's output — confirm it was written).
- [ ] **Step 3: Implement:** composer renders `include` blocks as their children (before the component lookup, next to `raw`); passes `sourceFile`/`rootDir` (`dirname(doc.rootFile)`) into `mdToLatex` per text node and into `trackLines`/component source-map entries; image case rebases a relative ref of a file other than the root by `path.relative(rootDir, dirname(sourceFile))`; `mapErrors` gains `rootDir`; doctor errors on any component named in `RESERVED_DIRECTIVES`. The diagram walker already recurses into children — add a test only if it does not (`prerenderDiagrams` on `multi/` with a mermaid fence in `01-intro.md` finds it).
- [ ] **Step 4: Run** tests + full suite — PASS.
- [ ] **Step 5: Commit** `feat(render): includes render in place; images and LaTeX errors resolve per file`.

---

### Task 6: CLI surfaces — errors as contracts, warnings, `file:line`, lint exit, docs

**Files:**
- Modify: `packages/druckform/src/commands/render.ts`, `src/commands/lint.ts`, `src/cli.ts`
- Modify: `claude-plugin/skills/druckform/SKILL.md` (new "Multi-file documents" section; error-handling line format), `docs/authoring.md` (include, Obsidian forms, `shift`, comments, `--strict`)
- Create: `.changeset/multi-file-include.md`
- Test: `packages/druckform/tests/integration/render.test.ts`, `tests/integration/lint.test.ts`

**Interfaces:**
- Consumes: `DocumentError`, `documentErrorToFinding`, `ParsedDocument.findings`, `mapErrors(…, rootDir)`.
- Produces: `lintCommand(templateArg, inFile, stylePath, json, strict = false)`; CLI `druck lint --strict`.

- [ ] **Step 1: Failing tests:**
  - render `--json` on `multi/missing.md` → `status: "error"`, finding `{ component: "document", file: "missing.md", line: <n> }`, `process.exit(1)`.
  - render `--json` on `multi/index.md` (tectonic mocked) → `status: "ok"`, `warnings` contains the frontmatter-ignored warning.
  - lint `--json` on `multi/index.md` → `ok: true` (warnings only), `findings` contains the warning, no exit.
  - lint with `strict = true` on the same → `ok: false`, exit 1.
  - lint `--json` on `multi/missing.md` → `ok: false`, finding with `file`.
  - lint text mode prints `[warning] include index.md:<n>: frontmatter of 02-body.md ignored` (spy on `console.error`).
- [ ] **Step 2: Run** `pnpm vitest run tests/integration/render.test.ts tests/integration/lint.test.ts` — FAIL.
- [ ] **Step 3: Implement:** wrap `parseDocument` in render and lint; `DocumentError` → contract with `documentErrorToFinding`. Render puts `doc.findings` in `warnings` (also on error contracts) and prints them in text mode as `[warning] …`. Lint appends `doc.findings`; `ok = !findings.some(f => f.severity === "error") && !(strict && findings.length > 0)`. Location format everywhere: `${component} ${file}:${line}` when `file` is set, else `${component}:${line}` as today. Pass `rootDir` to `mapErrors`. Add `--strict` to the `lint` command in `cli.ts`.
- [ ] **Step 4: Run** the two files + full suite — PASS.
- [ ] **Step 5: Docs + changeset.** SKILL.md and `docs/authoring.md`: include syntax (three forms), path rules, `shift`, frontmatter-ignored and duplicate warnings, HTML comments, `file:line` findings, lint exit (`--strict`). Changeset `"@druckform/core": minor` with a **Breaking changes** section: HTML comments are removed instead of rendered; `include` is a reserved directive name; `druck lint` no longer fails on warnings alone (use `--strict`); `Finding` gains `file`, text output shows `file:line`.
- [ ] **Step 6: Verify end to end:** from the repo root `pnpm -w build` and `pnpm -w test` — green. Then `node packages/druckform/dist/cli.js render --in packages/druckform/tests/fixtures/documents/multi/index.md --assets packages/druckform/tests/fixtures/documents/multi -t base --out <scratchpad>/multi.pdf` (any engine) → `✓ PDF written`; `pdftotext` (if available) shows Intro, Body, Nested, Appendix in order.
- [ ] **Step 7: Commit** `feat(cli): include errors and warnings in contracts with file:line; lint --strict`.
