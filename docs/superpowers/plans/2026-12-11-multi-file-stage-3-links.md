# Multi-file documents, Stage 3: Heading ids, links, section references Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every heading gets an id and a LaTeX label; Markdown links between included files and to anchors become working internal PDF links; `:ref{kind=section}` prints a section's number or title.

**Architecture:** A pure pass (`latex/heading-index.ts`) walks the *visible* tree (after `filterVisible`), parses each text node with the shared markdown-it instance, and assigns every heading an id (explicit `{#id}` or GitHub slug, scoped per file occurrence) and an opaque label `sec:<n>`. The composer builds the index once and hands each text node its heading labels and a resolver; the emitter (`tokens-to-latex.ts`) uses them for `\label`, `\hyperref` and plain-text fallbacks, and components reach the resolver through `ctx.resolveSection`. One checker (`parse/link-findings.ts`) reports unresolved links and refs as warnings in lint and render.

**Tech Stack:** TypeScript (ESM, `exactOptionalPropertyTypes`), zod, markdown-it, vitest, biome, LaTeX via tectonic (`hyperref` already loaded).

**Spec:** `docs/superpowers/specs/2026-12-11-multi-file-documents-design.md`, section "Stage 3 — Heading ids, links, section references" (and the "Breaking changes" list).

## Global Constraints

- Public repo: commits, changeset, docs and comments carry generic motivation only. No client, report or third-party template names.
- No new LaTeX packages. No new npm dependencies (write the slugger; do not add `github-slugger`). Contracts stay `schemaVersion: "1"`.
- Heading numbers come from LaTeX; Markdown headings carry no numbers.
- Slug (spec, verbatim): lower-case; drop every character that is not a Unicode letter, digit, space, `-` or `_`; spaces to `-`. Duplicates within one file get `-1`, `-2`, … in order. `## Mengengerüst` → `mengengerüst`.
- Explicit id: a trailing `{#id}` on a heading sets the id and is removed from the rendered text. `## Volumes {#volumes}` → id `volumes`, renders "Volumes".
- Labels are `sec:<n>`, `n` counting from 1 in document order over the visible tree. Ids are scoped per file.
- A file included twice: links target the **first visible** copy; the second copy's headings get their own labels but are not targets.
- The index is built after profile filtering: headings in hidden content are not link targets.
- Links table (spec): file in document → `\hyperref[<first heading>]{text}`; `file.md#id` / `#id` → `\hyperref[<label>]{text}`; `.md` file not in the document → `text` only + warning `link to file not included`; unknown anchor → `text` only + warning `unknown anchor`; URL with a scheme or any other relative link → `\href` as today.
- `.md` paths resolve relative to the linking file's directory.
- Frontmatter `xref-page: "true"` → after each internal link ` (\druckPageRefText~\pageref{<label>})`. Engine core defines `\newcommand{\druckPageRefText}{p.}`.
- `ref`: `kind` gains `section`; new param `show: number|title` (default `number`); `number` → `\ref{<label>}`, `title` → `\nameref{<label>}`; target is `id`, `file.md#id` or `file.md`; unresolved → the target text, plus a warning.
- `RenderCtx` gains required `resolveSection(target: string): string | undefined` and optional `directiveContent?: string` (raw, unescaped `[content]` of the inline directive being rendered).
- Base `block:heading` emits `\section{…}\label{<id>}`; `druck doctor` warns when a template's `block:heading` override never reads `element.id`.
- Link and ref findings are **warnings** in both lint and render (lint fails on them only with `--strict`). Every finding carries `file:line` (file relative to the root document's directory, posix separators) when the source file is known.
- The release notes call out every breaking change explicitly (user requirement), in a **Breaking changes** section first.
- `packages/druckform-mcp` is out of scope but must still build and pass its tests.
- Before every commit: `pnpm biome check .` from the repo root and `pnpm -w build`. Stage files by explicit path only (never `git add -A`).

## Rulings made while planning (spec silent)

- Inline directives contribute nothing to a heading's slug text (so `## Plan :todo[x]` has id `plan` in every profile; visibility never changes an id).
- Slug and explicit ids share one used-set per file occurrence; a generated slug that collides takes the next free `-N`; a second explicit `{#id}` with an id already used in that occurrence gets a warning `duplicate heading id '<id>'` and is not a target (it still gets its own label).
- A file with no visible heading: a link to `file.md` renders as text with warning `no heading to link to in <file>`.
- A `.md` link to a file that is part of the document but hidden in this profile: text only, warning `link target <file> is hidden in profile <profile>`.
- Links and refs inside hidden content are not checked (they are never rendered).
- Link warnings also appear on `render` (as `warnings`), consistent with "render warns, lint gates".

## Review Focus

1. **Non-ASCII and encoded targets** — markdown-it percent-encodes hrefs, so `[x](#mengengerüst)` arrives as `#mengenger%C3%BCst` and `[x](my%20chapter.md)` as written; both must resolve (decode path and fragment; a malformed escape falls back to the raw string). (Task 3 test.)
2. **Link from a subfolder upwards** — in `appendix/a.md`, `[back](../index.md#intro)` and `[x](./b.md)` resolve relative to `appendix/`. (Task 3 test.)
3. **Heading with markup** — ``## The `druck` CLI`` → `the-druck-cli`; ``## Plan :badge[new]`` → `plan`; and the `{#id}` strip works when the last inline token is not plain text (``## Use `x` {#use}``). (Task 1 and Task 2 tests.)
4. **LaTeX specials in link text** — `[50% & more](#x)` emits `\hyperref[sec:1]{50\% \& more}`; an unresolved one emits `50\% \& more` with no dangling brace. (Task 3 test.)
5. **Link inside a component's children and inside a heading** — `[x](b.md)` inside `:::callout` in `a.md` resolves relative to `a.md`; a link in a heading text still renders. (Task 3 test.)

---

### Task 1: Heading index

**Files:**
- Create: `packages/druckform/src/latex/heading-index.ts`
- Test: `packages/druckform/tests/unit/heading-index.test.ts`

**Interfaces:**
- Consumes: `markdown` from `src/latex/md-to-latex.ts`; `ASTNode`, `ParsedDocument`, `Finding` from `src/sdk/types.ts`.
- Produces:
  ```ts
  export function slugify(text: string): string;
  /** Splits a trailing `{#id}` off a heading's inline tokens, mutating the last text token; returns the id or undefined. */
  export function takeExplicitId(inline: Token): string | undefined;
  /** Plain text of a heading's inline tokens; inline directives contribute nothing. */
  export function headingText(inline: Token): string;
  export type Resolution =
    | { ok: true; label: string }
    | { ok: false; reason: "file-not-included" | "file-hidden" | "no-heading" | "unknown-anchor" };
  export interface HeadingIndex {
    /** Labels of the headings in this text node, in order (empty array when none). */
    labelsFor(node: ASTNode): string[];
    /** target: "#id", "id", "file.md", "file.md#id"; fromFile absolute or undefined (string input). */
    resolve(fromFile: string | undefined, target: string): Resolution;
    /** Duplicate explicit ids, as warnings with line (and absolute sourceFile in `file` — callers relativise). */
    findings: Finding[];
  }
  export function buildHeadingIndex(visibleNodes: ASTNode[], allFiles: string[], rootFile?: string): HeadingIndex;
  ```
  `labelsFor` is keyed by node object identity: callers pass the same node objects they built the index from. `allFiles` is `doc.files` (to tell "hidden" from "not included"). A text node's file is `node.sourceFile ?? rootFile ?? ""`.

- [ ] **Step 1: Write the failing tests** in `heading-index.test.ts`:
  - `slugify("Mengengerüst")` → `"mengengerüst"`; `slugify("The druck CLI")` → `"the-druck-cli"`; `slugify("What's new? (2026)")` → `"whats-new-2026"`; `slugify("a_b - c")` → `"a_b---c"`.
  - Parsing `"## The \`druck\` CLI"` with `markdown.parse`: `headingText` → `"The druck CLI"`; `"## Plan :badge[new]"` → `"Plan"`.
  - `takeExplicitId` on `"## Volumes {#volumes}"` returns `"volumes"` and the inline's text becomes `"Volumes"`; on ``"## Use `x` {#use}"`` returns `"use"`; on `"## Plain"` returns undefined and leaves the text unchanged.
  - One text node `"# A\n\n## A\n\n## A"` (file `/d/a.md`): `labelsFor` → `["sec:1","sec:2","sec:3"]`; `resolve("/d/a.md", "#a")`, `"#a-1"`, `"#a-2"` → those labels in order.
  - Two files: root `/d/index.md` text `"# Intro"`, include block whose child text node is `/d/b.md` `"# B\n\n## Detail"`: `resolve("/d/index.md", "b.md")` → label of `# B`; `resolve("/d/index.md", "b.md#detail")` → label of `## Detail`; `resolve("/d/b.md", "#detail")` same; `resolve("/d/index.md", "b.md#nope")` → `{ok:false, reason:"unknown-anchor"}`; `resolve("/d/index.md", "c.md")` with `allFiles` lacking c → `"file-not-included"`; with `allFiles` containing `/d/c.md` but no visible c node → `"file-hidden"`; a file present but with no heading → `"no-heading"`.
  - Same file included twice: labels continue (`sec:1`, `sec:2` for the copies), `resolve(..., "b.md#b")` → the first copy's label.
  - Explicit id beats slug and dedups: `"## X {#same}\n\n## Same"` → ids `same` and `same-1`; `"## X {#k}\n\n## Y {#k}"` → `findings` has one warning containing `duplicate heading id 'k'` and `resolve(.., "#k")` is the first.
  - Bare `"detail"` (no `#`) resolves like `"#detail"` in the current file. `fromFile` undefined with target `"#a"` resolves against file `""` (string input).
- [ ] **Step 2: Run** `pnpm --filter @druckform/core exec vitest run tests/unit/heading-index.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `heading-index.ts`. Walk recursively; an `include` component block starts a new file occurrence for its children; other component blocks continue the current occurrence. Each occurrence has its own used-id set; an occurrence registers targets (and the file's first heading) only if no earlier occurrence of that file registered. `resolve` splits `target` at the first `#`, `decodeURIComponent`s both parts (falling back to the raw part on error), resolves the path with `path.resolve(path.dirname(fromFile), p)`; a target without a path part is the current file. Do not mutate tokens other than in `takeExplicitId` (the index parses its own token copies).
- [ ] **Step 4: Run** the test file — Expected: PASS.
- [ ] **Step 5: Commit** `feat(links): heading index with GitHub slugs and per-file ids`.

### Task 2: Headings carry labels

**Files:**
- Modify: `packages/druckform/src/sdk/types.ts` (`BlockElement` heading gains `id?: string`)
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (`EmitOpts.headingLabels?: string[]`; `heading_open` calls `takeExplicitId` before rendering and passes the next label as `id`)
- Modify: `packages/druckform/src/latex/composer.ts` (build the index from `doc.nodes`, pass `headingLabels: index.labelsFor(node)` per text node)
- Modify: `packages/druckform/templates/base/components/block-heading.ts` (append `\label{<id>}` when `element.id` is set)
- Modify: `packages/druckform/src/commands/doctor.ts` (new `checkHeadingOverride`)
- Test: `tests/unit/tokens-to-latex.test.ts`, `tests/unit/composer-document.test.ts` (or a new `tests/unit/composer-headings.test.ts`), `tests/integration/doctor.test.ts` (whichever file holds doctor tests)

**Interfaces:**
- Consumes: `buildHeadingIndex`, `takeExplicitId` (Task 1).
- Produces: `BlockElement` `{ kind: "heading"; level: number; id?: string }`; `EmitOpts.headingLabels?: string[]` (consumed in order; when absent or exhausted, no `id`). Composer keeps the index in a local `headings` that Task 3 and 4 extend.

- [ ] **Step 1: Failing tests:**
  - Composer: a single-file doc `"# Intro\n\n## Mengengerüst\n\n## Volumes {#volumes}"` composes to tex containing `\section{Intro}\label{sec:1}`, `\subsection{Mengengerüst}\label{sec:2}`, `\subsection{Volumes}\label{sec:3}` and not `{\#volumes}`.
  - Emitter without `headingLabels`: ``"## Use `x` {#use}"`` → `\subsection{Use \texttt{x}}` (id stripped, no `\label`).
  - A heading inside `:::internal` rendered as `client` is absent and does not consume a label: `"# A\n\n:::internal\n# Hidden\n:::\n\n# B"` → `\section{B}\label{sec:2}`.
  - Doctor: a template whose `block:heading` override source does not contain `element.id` (or `.id`) gets one warning on component `block:heading` mentioning `\label`; base gets none.
- [ ] **Step 2: Run** those tests — Expected: FAIL.
- [ ] **Step 3: Implement.** Update the existing body snapshot (single-file headings now carry `\label{sec:N}`) and say so in the commit body; this is the only intended snapshot change. Doctor: for `resolved.components["block:heading"]` whose `sourcePath` is not base's `block-heading.ts`, read the source (`blankComments`) and warn unless it matches `/\bid\b/` after `element` (`/element\??\.id\b/` or destructured `id`): message `overrides block:heading but never reads element.id — emit \label{element.id} so links to headings land`.
- [ ] **Step 4: Run** `pnpm --filter @druckform/core test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(links): headings get ids and LaTeX labels`.

### Task 3: Links become internal links

**Files:**
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (`EmitOpts.resolve?: (target: string) => Resolution`, `EmitOpts.xrefPage?: boolean`; `link_open` / `link_close` via a per-call stack)
- Modify: `packages/druckform/src/latex/composer.ts` (per text node: `resolve: (t) => headings.resolve(file, t)`, `xrefPage: frontmatter["xref-page"] === "true"`; `ENGINE_CORE` gains `\newcommand{\druckPageRefText}{p.}`)
- Modify: `packages/druckform/templates/base/template.yaml` (frontmatter `xref-page: { type: string, required: false }`)
- Test: `tests/unit/tokens-to-latex.test.ts`, `tests/unit/composer-links.test.ts` (new), fixture `tests/fixtures/documents/links/` (`index.md`, `a.md`, `b.md`, `appendix/c.md`)

**Interfaces:**
- Consumes: `Resolution`, `HeadingIndex.resolve` (Task 1); composer `headings` (Task 2).
- Produces: `classifyLink(href: string): "external" | "internal"` exported from `tokens-to-latex.ts` — internal iff no scheme (`/^[a-z][a-z0-9+.-]*:/i` fails) and (starts with `#` or the path part ends in `.md`, case-insensitive). Task 5 reuses it.

- [ ] **Step 1: Failing tests** (parse the fixture with `parseDocument`, filter, compose; assert on tex):
  - `a.md` `[see B](b.md)` → `\hyperref[<label of b's first heading>]{see B}`; `[detail](b.md#detail)` → its label; `[here](#local)` → a.md's own heading.
  - `[gone](missing.md)` → `gone` with no `\href`/`\hyperref` around it; `[bad](b.md#nope)` → `bad`.
  - `[web](https://example.com)` and `[pdf](file.pdf)` → `\href{…}{…}` as before.
  - Review Focus 1: `[u](#mengengerüst)` (heading `## Mengengerüst` in a.md) and `[s](my%20chapter.md)` (file `my chapter.md` included) resolve.
  - Review Focus 2: in `appendix/c.md`, `[back](../index.md#intro)` and `[b](./../b.md)` resolve.
  - Review Focus 4: `[50% & more](#local)` → `\hyperref[sec:N]{50\% \& more}`; unresolved → `50\% \& more`, braces balanced (count `{` = `}` in the emitted paragraph).
  - Review Focus 5: `[x](b.md)` inside `:::callout` in `a.md` resolves.
  - With frontmatter `xref-page: "true"`: `\hyperref[sec:N]{see B} (\druckPageRefText~\pageref{sec:N})`; tex contains `\newcommand{\druckPageRefText}{p.}`.
  - String input (`parseMarkdownString`): `[x](#some-heading)` with `# Some heading` → `\hyperref[sec:1]{x}` (spec acceptance 6).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** `link_open`: external → `\href{…}{` and push `"}"`; internal and `ok` → `\hyperref[<label>]{` and push `}` plus the xref suffix when `xrefPage`; internal and not ok (or no `resolve`) → emit nothing and push `""`. `link_close` pops.
- [ ] **Step 4: Run** the package tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(links): Markdown links to included files and anchors become internal links`.

### Task 4: Section references

**Files:**
- Modify: `packages/druckform/src/sdk/types.ts` (`RenderCtx.resolveSection`, `RenderCtx.directiveContent?`)
- Modify: `packages/druckform/src/latex/inline-directive.ts` (meta carries `content: string` — the raw `[content]`, `""` when absent — for every directive)
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (inline dispatch renders with `{ ...opts.ctx, directiveContent }`)
- Modify: `packages/druckform/src/latex/composer.ts` (`resolveSection` on every ctx: text nodes resolve from the node's file, blocks from `block.sourceFile`; returns the label or undefined)
- Modify: `packages/druckform/templates/base/components/ref.ts`
- Modify: every `RenderCtx` literal: `src/commands/doctor.ts`, `tests/helpers/render-component.ts`, `tests/unit/frontmatter-context.test.ts`, `tests/unit/component-declarative.test.ts` (add `resolveSection: () => undefined`)
- Test: `tests/unit/ref.test.ts` (or the existing ref tests), `tests/unit/composer-links.test.ts`

**Interfaces:**
- Consumes: composer `headings` (Task 2).
- Produces: `ref` schema `{ kind: "fig" | "finding" | "section" (default "fig"), show: "number" | "title" (default "number") }`.

- [ ] **Step 1: Failing tests:**
  - Composer on the links fixture: `:ref[volumes]{kind=section}` in the file holding `## Volumes {#volumes}` → `\ref{sec:N}`; `{kind=section show=title}` → `\nameref{sec:N}`; `:ref[b.md#detail]{kind=section}` from `a.md` → `\ref{<detail label>}`; `:ref[b.md]{kind=section}` → b's first heading.
  - Unresolved `:ref[nowhere]{kind=section}` → `nowhere` (escaped text, no `\ref`). `:ref[a_b]{kind=section}` unresolved → `a\_b`.
  - `:ref[arch]` (default kind) still → `\ref{fig:arch}` (unchanged).
  - A component sees `ctx.directiveContent === "b.md#detail"` for `:x[b.md#detail]` (test component via the render-component helper or a stub template).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** `ref` with `kind === "section"`: `target = ctx.directiveContent ?? children`; `label = ctx.resolveSection(target)`; none → return `children`; else `show === "title" ? \nameref{label} : \ref{label}` (label is `sec:<n>`, safe for `raw()`). Update the `ref` meta description/example to mention `kind=section`.
- [ ] **Step 4: Run** `pnpm --filter @druckform/core test` and `pnpm -w build` (the `RenderCtx` change must type-check everywhere, mcp included) — Expected: PASS.
- [ ] **Step 5: Commit** `feat(links): :ref{kind=section} references a heading by number or title`.

### Task 5: Link and reference findings in lint and render

**Files:**
- Create: `packages/druckform/src/parse/link-findings.ts`
- Modify: `packages/druckform/src/commands/lint.ts`, `packages/druckform/src/commands/render.ts`
- Test: `tests/unit/link-findings.test.ts`, `tests/integration/lint.test.ts`, `tests/integration/render.test.ts`

**Interfaces:**
- Consumes: `buildHeadingIndex`, `Resolution` (Task 1); `classifyLink` (Task 3); `isTodoDirective(name, components, which)` from `parse/visibility.ts` — widen its `which` parameter to `string` (rename only if trivial) so `ref` aliases count by `meta.name === "ref"`.
- Produces:
  ```ts
  export function linkFindings(
    visibleDoc: ParsedDocument, // nodes already filtered for the profile
    profile: Profile,
    components?: ComponentMap,
  ): Finding[];
  ```
  All findings `severity: "warning"`, `component: "link"` (links) or `"ref"` (refs), `file` relative to the root's directory (posix), `line` = text node `sourceLine` + the block token's `map[0]` (same rule as `visibility-findings.ts`'s `walkInline`; reuse or extract it rather than copying). Messages: `link to file not included: <target>`, `unknown anchor: <target>`, `link target <file> is hidden in profile <profile>`, `no heading to link to in <file>`, `unresolved section reference: <target>`; plus the index's duplicate-id findings with `file` relativised.

- [ ] **Step 1: Failing tests:**
  - Unit: on the links fixture, one warning per broken link above, each with the right `file`/`line`; `:ref[nowhere]{kind=section}` gives `unresolved section reference: nowhere`; a `ref` with default kind is not checked; a broken link inside hidden content (client profile) gives no finding; a link to a hidden include gives the `hidden in profile client` message.
  - Integration lint: `druck lint` on the fixture (with `--profile internal` if the fixture has todos; it should not) exits 0 and lists the warnings; with `--strict` exits non-zero.
  - Integration render: the contract's `warnings` contain the link warnings and the PDF is still produced (tectonic mocked as in the existing tests).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** and wire: lint computes `filterVisible(doc.nodes, profile, resolved.components)` and pushes `linkFindings` after the visibility findings; render pushes them into `warnings` next to the visibility gate.
- [ ] **Step 4: Run** `pnpm --filter @druckform/core test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(lint): report broken links and section references`.

### Task 6: Docs, release notes, real-PDF check

**Files:**
- Create: `.changeset/cross-file-links.md` (`"@druckform/core": minor`)
- Modify: `docs/authoring.md`, `docs/extending-druckform.md`, the druckform SKILL.md files that document authoring syntax (find them with `grep -rl "kind=finding" --include=SKILL.md .`)

- [ ] **Step 1: Changeset.** Summary line, then **Breaking changes** first, one bullet each: `.md` links to included files become internal links and others render as plain text instead of a dead `\href`; a trailing `{#id}` on a heading is consumed as its id; `RenderCtx` gains required `resolveSection` (code that builds its own `RenderCtx` must add it); templates overriding `block:heading` must emit `\label{element.id}` (doctor warns). Then the features: heading ids and slugs, `xref-page`, `\druckPageRefText`, `:ref{kind=section show=…}`, link warnings.
- [ ] **Step 2: Docs.** authoring: heading ids (slug rule, `{#id}`, per-file scope), links table, `xref-page`, section refs, the new warnings. extending: `element.id` on `block:heading`, `ctx.resolveSection`, `ctx.directiveContent`, `\druckPageRefText`.
- [ ] **Step 3: Real PDF.** Render the links fixture with the real engine (`node packages/druckform/dist/cli.js render tests/fixtures/documents/links/index.md --profile internal`), then `pdftotext` it: the section number appears where `:ref{kind=section}` stands, the title where `show=title`, "p. N" after links with `xref-page`, and the PDF has internal link annotations (`grep -c "/GoTo\|/Dest" <pdf>` or `pdfinfo`/`qpdf --show-npages` equivalent available locally). Record the result in the report; no test file.
- [ ] **Step 4:** `pnpm biome check .` and `pnpm -w build` at the root, `pnpm turbo test --force` — Expected: all green (core and mcp).
- [ ] **Step 5: Commit** `docs: heading ids, cross-file links, section references`.
