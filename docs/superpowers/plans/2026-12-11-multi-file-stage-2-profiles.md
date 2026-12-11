# Multi-file documents, Stage 2: Visibility Profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One source renders a `client` or an `internal` PDF, with drafts opt-in, open todos gated by lint, and the effective profile always stated.

**Architecture:** The profile is resolved from CLI flag → frontmatter → default `client` in a small command-level module. A pure tree pass (`parse/visibility.ts`) drops hidden component blocks after parsing and before diagram pre-rendering; inline directives are hidden at dispatch time in `tokens-to-latex.ts`, using the profile carried on `RenderCtx`. Todos are ordinary base components; the engine decides their visibility. Lint and render share one checker for todo/draft findings and differ only in severity.

**Tech Stack:** TypeScript (ESM, `exactOptionalPropertyTypes`), zod, markdown-it, yargs, vitest, biome, LaTeX via tectonic.

**Spec:** `docs/superpowers/specs/2026-12-11-multi-file-documents-design.md`, section "Stage 2 — Visibility profiles" (and the "Breaking changes" list).

## Global Constraints

- Public repo: commits, changeset, docs and comments carry generic motivation only. No client, report or third-party template names.
- No new LaTeX packages. No new npm dependencies. Contracts stay `schemaVersion: "1"`; new fields are additive.
- Profiles are exactly `client` and `internal`; default `client`. `--profile` beats frontmatter `profile:`. Any other value is an error.
- `includeDrafts`: `--include-drafts` beats frontmatter `drafts: "true"`; default false.
- Engine attributes (user decision): `audience=internal|client|all` (default `all`) and the valueless flag `draft` (`draft` or `draft=true`; absent = final). Not `status`.
- Reserved directive names after this stage: `raw`, `include`, `internal`, `draft`. Reserved param names: `audience`, `draft` (doctor error).
- Profile line, text mode, stderr, first line of output, on success and failure: `Profile: <name> (<source>) · drafts: <included|hidden>[ (<drafts source>)]` where `<source>` is `--profile`, `frontmatter` or `default`, and the drafts suffix is ` (--include-drafts)` or ` (frontmatter)`, omitted when the drafts value is the default. Examples: `Profile: client (default) · drafts: hidden`, `Profile: internal (frontmatter) · drafts: included (--include-drafts)`.
- Contracts: `profile: { name, source, includeDrafts, draftsSource }`, sources `"flag" | "frontmatter" | "default"`.
- `druck lint` fails only on errors (`--strict` for warnings). Todo/draft checks are errors in lint, warnings in render; render still produces the PDF.
- Single-file documents without profile syntax render exactly as before (the body snapshot test stays green).
- Every finding carries `file:line` (file relative to the root document's directory, posix separators) when the source file is known.
- The release notes call out every breaking change explicitly (user requirement).
- `packages/druckform-mcp` is out of scope but must still build and pass its tests.
- Before every commit: `pnpm biome check .` from the repo root (not only the package) and `pnpm -w build`.

## Review Focus

1. **A diagram fence inside hidden content** — `:::internal` holding a ```` ```mermaid ```` fence, rendered as `client`: the diagram is never pre-rendered (no mermaid run) and no `\includegraphics` appears. (Task 2 test.)
2. **Engine attributes on an alias** — `:::note{title="x" audience=internal}` hides in `client`; in `internal` the callout renders and `audience` never reaches the component's params. (Task 2 test.)
3. **`:todo` inside a fenced code block** stays literal text in every profile and is not reported by lint. (Task 4 test.)
4. **A parse error in an included file** still yields a contract carrying `profile` (resolved from flag + the root file's frontmatter). (Task 1 test.)
5. **Hidden inline directive inside a heading or table cell** — `# Plan :badge[secret]{audience=internal}` in `client`: the badge text is absent from the heading's LaTeX (and so from the TOC). (Task 2 test.)

---

### Task 1: Profile resolution, CLI flags, profile line, contracts, `ctx.profile`

**Files:**
- Create: `packages/druckform/src/commands/profile.ts`
- Modify: `packages/druckform/src/sdk/types.ts` (types below; `RenderCtx` fields; contracts)
- Modify: `packages/druckform/src/index.ts` (export `Profile`, `ProfileInfo`, `Visibility` types)
- Modify: `packages/druckform/src/latex/composer.ts` (new last param `visibility`, put on every ctx)
- Modify: `packages/druckform/src/commands/render.ts`, `packages/druckform/src/commands/lint.ts`, `packages/druckform/src/cli.ts`
- Modify: `packages/druckform/src/commands/doctor.ts` (the `RenderCtx` literal in `checkDocumentShell`), and `RenderCtx` literals in `tests/unit/frontmatter-context.test.ts`, `tests/unit/component-declarative.test.ts`
- Modify: `packages/druckform/templates/base/template.yaml` (declare frontmatter `profile`, `drafts`, `watermark`, all optional strings, no defaults)
- Test: `packages/druckform/tests/unit/profile.test.ts`, `tests/integration/render.test.ts`, `tests/integration/lint.test.ts`, `tests/unit/composer-document.test.ts`

**Interfaces:**
- Produces (sdk/types.ts):
  ```ts
  export type Profile = "client" | "internal";
  export interface Visibility { profile: Profile; includeDrafts: boolean }
  export type SettingSource = "flag" | "frontmatter" | "default";
  export interface ProfileInfo { name: Profile; source: SettingSource; includeDrafts: boolean; draftsSource: SettingSource }
  // RenderCtx gains (required):  profile: Profile;  includeDrafts: boolean;
  // RenderContract and LintContract gain:  profile?: ProfileInfo;
  ```
- Produces (commands/profile.ts):
  - `resolveProfile(flags: { profile?: string | undefined; includeDrafts?: boolean | undefined }, frontmatter: Record<string, string>): ProfileInfo` — throws `DocumentError` (message `profile must be 'client' or 'internal' (got '<v>')`, no file/line) for a bad frontmatter value. `drafts: "true"` → true; any other frontmatter value → false with source `frontmatter`.
  - `formatProfileLine(p: ProfileInfo): string` — exact format in Global Constraints.
  - `readRootFrontmatter(inFile: string): Record<string, string>` — frontmatter of the root file only, `{}` if unreadable; used when `parseDocument` throws.
- Produces (composer): `composeDocument(doc, template, style, diagramMap, assetsRoot, workDir = os.tmpdir(), visibility: Visibility = { profile: "client", includeDrafts: false })`.
- CLI: `render` and `lint` gain `--profile` (yargs `choices: ["client", "internal"]`, no default) and `--include-drafts` (boolean, **no default**, so the source is knowable). `renderCommand`/`lintCommand` take one trailing options object `{ profile?: string; includeDrafts?: boolean }` (lint also gets `allowTodos` in Task 4; add the field now, unused).

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/profile.test.ts`:
  - `resolveProfile({}, {})` → `{ name: "client", source: "default", includeDrafts: false, draftsSource: "default" }`.
  - `resolveProfile({}, { profile: "internal" })` → name `internal`, source `frontmatter`.
  - `resolveProfile({ profile: "client" }, { profile: "internal" })` → name `client`, source `flag`.
  - `resolveProfile({}, { drafts: "true" })` → includeDrafts true, draftsSource `frontmatter`; `resolveProfile({ includeDrafts: true }, {})` → draftsSource `flag`.
  - `resolveProfile({}, { profile: "public" })` throws `/profile must be 'client' or 'internal' \(got 'public'\)/`.
  - `formatProfileLine` returns exactly `Profile: client (default) · drafts: hidden` and `Profile: internal (frontmatter) · drafts: included (--include-drafts)` and `Profile: client (--profile) · drafts: hidden (frontmatter)` for the matching inputs.
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/profile.test.ts` (from `packages/druckform`). Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/commands/profile.ts` and the types. Run the test again. Expected: PASS.
- [ ] **Step 4: Write failing tests for ctx and contracts:**
  - `composer-document.test.ts`: a fixture TS component (add `tests/fixtures/templates/profilectx/` extending `base`, component `probe` leaf emitting `PROFILE=${ctx.profile} DRAFTS=${ctx.includeDrafts}`) → `composeDocument(..., "/tmp", { profile: "internal", includeDrafts: true })` output contains `PROFILE=internal DRAFTS=true`; with the default visibility, `PROFILE=client DRAFTS=false`.
  - `render.test.ts` (tectonic mocked, as the file already does): JSON contract has `profile: { name: "client", source: "default", includeDrafts: false, draftsSource: "default" }`; with frontmatter `profile: internal` → source `frontmatter`; with option `{ profile: "client" }` over that frontmatter → source `flag`. Text mode: the **first** `console.error` call is the profile line (spy on `console.error`). A document whose include is missing (existing `tests/fixtures/documents/multi/` missing-include fixture) with root frontmatter `profile: internal` → the error contract still carries `profile.name === "internal"` (Review Focus 4; add a fixture `missing-internal.md` if none fits).
  - `lint.test.ts`: lint JSON contract carries `profile` the same way; text mode prints the profile line first.
- [ ] **Step 5: Run** those test files. Expected: FAIL (no `profile` field, composer ignores the arg).
- [ ] **Step 6: Implement:** composer puts `profile`/`includeDrafts` on `baseCtx`; render and lint resolve the profile right after parsing (via `readRootFrontmatter` when parsing throws), print the line first in text mode (stderr, `console.error`), attach `profile` to every contract they emit (including template-not-found and parse-error contracts), and pass `visibility` to `composeDocument`. A bad frontmatter profile becomes an error contract (finding component `frontmatter`), exit 1. Wire the flags in `cli.ts`. Fix the `RenderCtx` literals listed under Files.
- [ ] **Step 7: Run** `pnpm vitest run` (package) then from the repo root `pnpm -w build && pnpm -w test && pnpm biome check .`. Expected: all green.
- [ ] **Step 8: Commit** `feat(cli): resolve and print the render profile; ctx.profile and ctx.includeDrafts`.

---

### Task 2: Marking and filtering content (`:::internal`, `:::draft`, `audience`, `draft`)

**Files:**
- Create: `packages/druckform/src/parse/visibility.ts`
- Modify: `packages/druckform/src/parse/parser.ts` (`RESERVED_DIRECTIVES` gains `internal`, `draft`)
- Modify: `packages/druckform/src/commands/render.ts` (filter before `prerenderDiagrams`)
- Modify: `packages/druckform/src/latex/composer.ts` (reserved `internal`/`draft` are transparent; strip engine attrs before merging params)
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (inline: hide or strip at dispatch)
- Modify: `packages/druckform/src/commands/lint.ts` (`lintNodes` recurses through `internal`/`draft` like `include`; strips engine attrs before `schema.parse`)
- Modify: `packages/druckform/src/commands/doctor.ts` (error for a component whose JSON schema declares a param `audience` or `draft`; reserved-name check already covers the new names)
- Test: `tests/unit/visibility.test.ts`, `tests/unit/composer-visibility.test.ts`, `tests/integration/doctor.test.ts`, `tests/integration/render.test.ts`

**Interfaces:**
- Consumes: `Visibility` (Task 1).
- Produces (parse/visibility.ts):
  - `isHidden(params: Record<string, string>, v: Visibility, reservedName?: string): boolean` — the spec's table: hidden when `audience === "internal"` (or name `internal`) and profile `client`; when `audience === "client"` and profile `internal`; when `draft` is present and not `"false"` (or name `draft`) and `!v.includeDrafts`. `audience=all` or absent never hides.
  - `stripEngineAttrs(params: Record<string, string>): Record<string, string>` — copy without `audience`, `draft`.
  - `filterVisible(nodes: ASTNode[], v: Visibility): ASTNode[]` — new tree; drops every component block for which `isHidden(block.params, v, block.name)` (applies to `include` blocks too, hiding the whole file); recurses into children of kept blocks. Text nodes are kept.
  - `ENGINE_ATTRS = ["audience", "draft"] as const`.

- [ ] **Step 1: Write failing unit tests** (`tests/unit/visibility.test.ts`) using `parseMarkdownString`:
  - Table cases for `isHidden`: `{audience:"internal"}` hidden in client, shown in internal; `{audience:"client"}` hidden in internal; `{draft:"true"}` hidden unless includeDrafts; `{draft:"false"}` never hidden by draft; name `internal` and name `draft` behave like the attributes.
  - `filterVisible` on `:::internal\nSecret\n:::\nPublic` (client) keeps only the `Public` text; nested `:::callout{title="a"}` inside `:::draft` is dropped when drafts are hidden.
  - An `include` block with `audience=internal` (use `tests/fixtures/documents/multi/` with a new root `hidden-include.md`: `::include[01-intro.md]{audience=internal}`) is dropped in client (acceptance 7).
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/visibility.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/parse/visibility.ts`; add the reserved names. Expected: PASS.
- [ ] **Step 4: Write failing compose-level tests** (`tests/unit/composer-visibility.test.ts`; compose `filterVisible(doc.nodes, v)` then `composeDocument(..., v)` against the bundled `report` template):
  - Default visibility, `:::internal\nSecret text\n:::` → `Secret text` absent (acceptance 4).
  - `# Draft heading` inside `:::draft` with drafts hidden → no `Draft heading` in the tex, so no TOC entry (acceptance 3); with `includeDrafts: true` → present.
  - `:::note{title="Budget" audience=internal}` → absent in client; in internal the callout renders and a fixture spy component confirms `audience` is not in its params (Review Focus 2: add a `paramspy` container to the Task 1 `profilectx` fixture that emits `KEYS=<sorted param keys>`).
  - Inline `Text :badge[secret]{audience=internal} end` → `secret` absent in client, present in internal; `# Plan :badge[secret]{audience=internal}` → heading LaTeX lacks `secret` in client (Review Focus 5).
  - Render path (`render.test.ts`, mermaid pre-render spied or mocked as existing diagram tests do): `:::internal` holding a mermaid fence, profile client → the pre-renderer receives no fence and the tex has no `\includegraphics` (Review Focus 1).
  - Doctor: a fixture template with a component whose schema has `audience` → doctor error naming the param; a component named `draft` → reserved-name error.
- [ ] **Step 5: Run** those tests. Expected: FAIL.
- [ ] **Step 6: Implement** the composer/inline/lint/doctor/render changes listed under Files. Inline dispatch reads `opts.ctx.profile`/`opts.ctx.includeDrafts`, returns `""` for a hidden directive, and passes `stripEngineAttrs(params)` otherwise.
- [ ] **Step 7: Run** package tests, then repo root `pnpm -w build && pnpm -w test && pnpm biome check .`. Expected: green; the single-file body snapshot is unchanged.
- [ ] **Step 8: Commit** `feat(parse): visibility profiles hide internal, client-only and draft content`.

---

### Task 3: Todos, todo summary, draft notes

**Files:**
- Create: `packages/druckform/templates/base/components/todo.ts` (inline), `packages/druckform/templates/base/components/todo-summary.ts` (leaf)
- Modify: `packages/druckform/templates/base/template.yaml` (register both; colour token `todo`, base default a warm highlight, e.g. `"#F5C518"`)
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (drop `:todo` in `client` before dispatch)
- Modify: `packages/druckform/src/latex/composer.ts` (`draft` block with a `note`, rendered in `internal` with drafts included: emit the template's `todo` component with params `{ who: "draft" }` and children `escapeTeX(note)` as its own paragraph before the draft's children)
- Modify: `packages/druckform/src/latex/md-to-latex.ts` (export the configured markdown-it instance as `markdown`, used by Task 4)
- Test: `tests/unit/composer-todo.test.ts`, `tests/integration/bundled-template-tokens.test.ts` (must stay green with the new token), examples gallery tests (if they enumerate base components, add examples)

**Interfaces:**
- `todo`: inline, schema `{ who: z.string().optional() }`, `acceptsChildren: true`, `requiredTokens: ["todo"]`. Renders `\druckTodo{<escaped who>}{<children>}`. Preamble defines `\druckTodo` as an inline coloured box "TODO (who): text" (no "(who)" when empty) using xcolor name `druckTodo`, and writes `\addcontentsline{tdo}{druckTodoEntry}{…}` with the who and text; defines `\l@druckTodoEntry` and `\druckTodoSummaryTitle` (default `Open items`, via `\providecommand` so templates can `\renewcommand`).
- `todo-summary`: leaf, no params. In `internal` renders `\section*{\druckTodoSummaryTitle}\@starttoc{tdo}` (wrapped in `\makeatletter`/`\makeatother` as the consulting `findings-summary` does); in `client` renders `""`.
- Engine: in `client`, an inline directive named `todo` is dropped (returns `""`) before registry lookup, regardless of the template's `todo`.

- [ ] **Step 1: Write failing tests** (`tests/unit/composer-todo.test.ts`, bundled `report` template, compose as in Task 2):
  - internal: `Check :todo[the **numbers**]{who=ana} now` → tex contains `\druckTodo{ana}{the \textbf{numbers}}`.
  - client: same source → no `\druckTodo`, no `numbers`.
  - internal: `::todo-summary` → contains `\@starttoc{tdo}`; client → contains neither `\@starttoc{tdo}` nor `\druckTodoSummaryTitle` in the body.
  - internal + includeDrafts: `:::draft{note="verify figures"}\nBody\n:::` → `\druckTodo{draft}{verify figures}` precedes `Body`; client + includeDrafts → `Body` without the marker; internal without drafts → neither.
- [ ] **Step 2: Run** the test file. Expected: FAIL.
- [ ] **Step 3: Implement** the components, token, engine drop and draft marker.
- [ ] **Step 4: Run** package tests and the repo-root build/test/biome. Expected: green. Then a real render (tectonic is installed locally) of a scratch document with two todos and `::todo-summary` under `--profile internal`; `pdftotext` shows both todo texts and an `Open items` list with page numbers (acceptance 6). Note the command and output in the report.
- [ ] **Step 5: Commit** `feat(base): todo and todo-summary components; draft notes in internal renders`.

---

### Task 4: Lint gate and render warnings

**Files:**
- Create: `packages/druckform/src/parse/visibility-findings.ts`
- Modify: `packages/druckform/src/commands/lint.ts`, `packages/druckform/src/commands/render.ts`, `packages/druckform/src/cli.ts` (`lint --allow-todos`, boolean, default false)
- Test: `tests/unit/visibility-findings.test.ts`, `tests/integration/lint.test.ts`, `tests/integration/render.test.ts`

**Interfaces:**
- Consumes: `markdown` (Task 3), `filterVisible` (Task 2), `ProfileInfo` (Task 1).
- Produces: `visibilityFindings(doc: ParsedDocument, p: ProfileInfo, opts: { checkTodos: boolean; severity: "error" | "warning" }): Finding[]`
  - Todo check (when `p.name === "client"` and `checkTodos`): every inline `todo` directive anywhere in the **unfiltered** tree (inside hidden containers and includes too), found by parsing each text node with `markdown.parse` and walking inline tokens recursively (directive children included). Finding: component `todo`, message `open todo: <plain text of the todo>` plus ` (<who>)` when set, `line` = text node `sourceLine` + the enclosing block token's `map[0]`, `file` relative to the root document's directory.
  - Draft check (when `p.name === "client"` and `p.includeDrafts`): in `filterVisible(doc.nodes, { profile: "client", includeDrafts: true })`, every `draft` block, every block with a `draft` attribute, and every inline directive with a `draft` attribute; do not recurse into a block already reported. Component `draft`, message `draft content rendered in the client profile`.
- Lint: errors; `--allow-todos` sets `checkTodos: false`. Render: warnings, added to `contract.warnings`; the PDF is still produced.

- [ ] **Step 1: Write failing tests:**
  - unit: `:todo[x]` inside ```` ``` ```` fences produces no finding (Review Focus 3); a todo inside `:::internal` in an included file produces a finding with that file and its line; draft findings only when `includeDrafts`.
  - `lint.test.ts`: fixture with one `:todo` (line 5) → `--profile client` exits 1 with a `todo` error at line 5; `--allow-todos` → exits 0; `--profile internal` → exits 0 (acceptance 2).
  - `render.test.ts`: same fixture, client → contract `status: "ok"` with a `todo` warning at line 5.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** package tests and the repo-root build/test/biome. Expected: green.
- [ ] **Step 5: Commit** `feat(lint): open todos and client drafts gate lint and warn on render`.

---

### Task 5: Watermark

**Files:**
- Modify: `packages/druckform/templates/base/components/document.ts`
- Modify: `packages/druckform/templates/base/template.yaml` (colour token `watermark`, base default light grey, e.g. `"#D9D9D9"`; the shell declares `requiredTokens: ["watermark"]`)
- Test: `tests/integration/document-shell-frontmatter.test.ts`

**Interfaces:**
- Consumes: `ctx.profile` (Task 1), frontmatter `watermark` (declared in Task 1).
- The base shell, when `ctx.profile === "internal"` and `frontmatter.watermark` is non-empty, emits after `stylePreamble` and **before** `componentPreamble` (so component preambles may `\renewcommand` it) a default `\newcommand{\druckWatermark}[1]{…}` that draws `#1` large, rotated, centred on the page in xcolor `druckWatermark`, and `\AddToHook{shipout/background}{\druckWatermark{<escaped text>}}`. Kernel picture-mode only (no `eso-pic`, no `tikz`, no new package; `graphicx` is already loaded for `\rotatebox`/`\scalebox`). In `client`, nothing is emitted.

- [ ] **Step 1: Write failing tests:** internal + `watermark: "DRAFT"` → shell output contains `\AddToHook{shipout/background}` and `\druckWatermark{DRAFT}`; client → neither; internal without `watermark` → neither.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** package tests and repo-root build/test/biome; then a real tectonic render with `--profile internal` and `watermark: "DRAFT"`: compile succeeds and `pdftotext` shows `DRAFT` on every page; a `--profile client` render of the same file has no `DRAFT`. Note commands and output in the report.
- [ ] **Step 5: Commit** `feat(base): watermark for internal renders`.

---

### Task 6: Docs, changeset, end-to-end acceptance

**Files:**
- Modify: `docs/authoring.md`, `claude-plugin/skills/druckform-authoring/SKILL.md`, `claude-plugin/skills/druckform/SKILL.md` (if it documents `render`/`lint` flags), `docs/extending-druckform.md` (`ctx.profile`, `ctx.includeDrafts`; reserved params)
- Create: `.changeset/visibility-profiles.md` (minor for `@druckform/core`)
- Create: `packages/druckform/tests/fixtures/documents/profiles/index.md` (+ one included file) covering one `:todo`, one `:::internal`, one `:::draft{note=…}`, one `audience=client` block, `::todo-summary`

**Changeset content:** a **Breaking changes** section first, listing:
- Default profile is `client`: `:todo`, `:::internal`, `audience=internal` content and drafts are hidden unless requested; `druck lint` fails on open todos by default (`--profile internal` or `--allow-todos`).
- `internal` and `draft` are reserved directive names; templates cannot define components with those names.
- `audience` and `draft` are engine attributes on every directive; a component param with either name no longer reaches the component (`doctor` reports an error).
- `RenderCtx` gains required `profile` and `includeDrafts`; code that builds its own `RenderCtx` must add them.
- `composeDocument` takes an optional trailing `visibility` argument (default `client`, drafts hidden).
Then a **New** section: `--profile`, `--include-drafts`, frontmatter `profile`/`drafts`/`watermark`, the profile line and contract field, `:todo`, `::todo-summary`, `todo`/`watermark` colour tokens, `\druckWatermark`, `\druckTodoSummaryTitle`, `--allow-todos`.

- [ ] **Step 1: Write** the docs and changeset (generic wording).
- [ ] **Step 2: Acceptance renders** with the local tectonic: render the fixture four times (client/internal × with/without `--include-drafts`) and check with `pdftotext` that the text matches the spec's visibility table (acceptance 1); confirm the profile line is printed in each run (acceptance 8). Save nothing into the repo; record commands and the relevant output in the report.
- [ ] **Step 3: Run** repo-root `pnpm -w build && pnpm -w test && pnpm biome check .`. Expected: green.
- [ ] **Step 4: Commit** `docs: visibility profiles, todos and watermark`.
