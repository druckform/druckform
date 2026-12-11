# Alias Resolution and Colour-Name Helper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Component aliases resolve against the final (overridden) parent, and components get `ctx.color(name)` / declarative `type: color` for bare xcolor names.

**Architecture:** The resolver records `extends` aliases as references during the chain walk and resolves them to concrete entries after the whole chain is merged. A shared `colorName()` helper in the style compiler backs a new `RenderCtx.color`, wired into every place a `RenderCtx` is built; `doctor` and the declarative loader learn about it.

**Tech Stack:** TypeScript, vitest, zod, js-yaml; package `packages/druckform` (`@druckform/core`).

**Spec:** `docs/superpowers/specs/2026-12-11-alias-resolution-and-color-helper-design.md`

## Global Constraints

- Repo is public: commit messages, changesets, comments and docs state generic motivation only — no client, report or third-party template names.
- `ResolvedComponentEntry` shape stays unchanged; consumers only ever see concrete entries.
- `ctx.token` semantics unchanged.
- Run tests from `packages/druckform`: `pnpm vitest run <path>`. Before the last commit run `pnpm -w build` (root) to catch tsc regressions, and `pnpm vitest run` for the full suite.
- One changeset: `"@druckform/core": minor`.

## Review Focus

1. **Override by auto-discovery** — a child that overrides `callout` only by dropping `components/callout.ts` into its directory (no `template.yaml` entry) must also be followed by the aliases. Pinned in Task 1 (fixture `aliasfollow` uses auto-discovery).
2. **Same-name refinement of an alias** — bundled `report` refines `infobox` (itself an alias of `callout`); a grandchild overriding `callout` must still reach `infobox`. Pinned in Task 1 (`aliasfollow` extends `report`).
3. **Alias of an alias** — fixture `aliasing` (`restated: extends base.infobox`) must resolve to callout's source with `variant` + `accent` defaults. Already tested; must stay green.
4. **Bad colour from document params** — `:::box{bg=nope}` on a declarative `type: color` param must throw `Unknown colour token 'nope'`, not emit LaTeX that fails later. Pinned in Task 3.
5. **doctor's document-shell probe** — a shell calling `ctx.color` must not produce a false "throwing shell" finding: doctor's ctx validates against the resolved template's style colours. Pinned in Task 2.

---

### Task 1: Aliases resolve after the chain is merged

**Files:**
- Modify: `packages/druckform/src/template/resolver.ts:24-93`
- Create fixtures: `packages/druckform/tests/fixtures/templates/aliasfollow/{template.yaml,components/callout.ts}`, `.../aliasredeclare/{template.yaml,components/callout.ts}`, `.../aliasorphan/template.yaml`
- Test: `packages/druckform/tests/unit/template-resolver.test.ts`, `packages/druckform/tests/unit/composer-document.test.ts`

**Interfaces:**
- Produces: no new exports. Internal type in resolver.ts:
  `type MergedEntry = { kind: "concrete"; sourcePath; templateDir; defaults; description?; example? } | { kind: "alias"; aliasOf: string; defaults; description?; example? }`
  and `function resolveAliases(merged: Map<string, MergedEntry>, leafName: string): Map<string, ConcreteEntry>`.

Fixtures:
- `aliasfollow`: `extends: report`, no `components:` key; `components/callout.ts` is a TS component named `callout` with schema `{ title: z.string(), variant: z.string().default("info"), accent: z.string().optional() }`, `acceptsChildren: true`, rendering `\childCallout{<variant>}{<title>}` + children.
- `aliasredeclare`: `extends: base`; `components: { callout: { source: components/callout.ts }, note: { extends: base.callout, defaults: { accent: warning } } }` (same callout.ts content as above).
- `aliasorphan`: `extends: base`; `components: { callout: null }`.

- [ ] **Step 1: Write failing tests** in `template-resolver.test.ts`, new `describe("aliases follow the effective parent")`, loading `BUNDLED` + `FIXTURES`:
  - `aliasfollow`: for each of `note, tip, warning, danger, infobox`, `components[x].sourcePath` equals `components.callout.sourcePath` and ends with `aliasfollow/components/callout.ts`; `warning.defaults.variant === "warn"`; `infobox.defaults` toMatchObject `{ variant: "info", accent: "warning" }` (report's refinement kept).
  - `aliasredeclare`: `note.sourcePath` is the child callout; `note.defaults` toEqual `{ variant: "info", accent: "warning" }`; `tip.defaults.variant === "tip"`.
  - `aliasorphan`: `resolveTemplate` rejects with `/Component '(note|tip|warning|danger|infobox)' extends 'callout', which is not defined in template 'aliasorphan'/`.
  - `aliasing` existing test: tighten to `restated.sourcePath === callout.sourcePath` and defaults toMatchObject `{ variant: "info", accent: "accent" }`.
  - `report` existing same-name test stays as is.
- [ ] **Step 2: Write failing render test** in `composer-document.test.ts`: resolve `aliasfollow`, `composeDocument(parseMarkdownString(':::warning{title="T"}\nBody\n:::'), …)`; expect tex toContain `\childCallout{warn}{T}`.
- [ ] **Step 3: Run** `pnpm vitest run tests/unit/template-resolver.test.ts tests/unit/composer-document.test.ts` — expect the new tests to FAIL (aliases still on base callout).
- [ ] **Step 4: Implement in `resolver.ts`.** Discovery and `source:` entries store `kind: "concrete"`. Tombstone unchanged. For `extends` (parse `parentName` as today; unknown parent at declaration time still throws the existing error):
  - same name (`parentName === compName`): if the current entry is an alias → new alias entry with the same `aliasOf` and defaults `{...current.defaults, ...override.defaults}`; if concrete → snapshot as today (concrete, merged defaults).
  - different name: alias entry `{ aliasOf: parentName, defaults: {...(current entry under compName if it is an alias ? its defaults : {}), ...override.defaults} }`; `description`/`example` from the override, else from the previous alias entry under `compName`.
  After the chain walk, `resolveAliases` follows `aliasOf` hops to a concrete entry: defaults merged target → … → alias (outermost last); description/example = nearest defined along the hop chain from the alias outward; missing target → `Component '<alias>' extends '<target>', which is not defined in template '<leaf>'`; revisiting a name → `Alias cycle: a → b → a`. Step 3 (loading defs) then iterates the resolved map.
- [ ] **Step 5: Run** the two test files — expect PASS. Then `pnpm vitest run` — expect all green (fixtures with resolve errors are only resolved by name, like `aliasbad`; if a test iterates every fixture template, exclude `aliasorphan` there the way `aliasbad` is handled).
- [ ] **Step 6: Commit** `fix(template): aliases follow an overridden parent component`.

---

### Task 2: `ctx.color` and doctor support

**Files:**
- Modify: `packages/druckform/src/style/compiler.ts` (add `colorName`), `src/sdk/types.ts:97-112` (`RenderCtx.color`), `src/latex/composer.ts:59-78`, `src/commands/doctor.ts:96-140`, `tests/helpers/render-component.ts`
- Create fixtures: `packages/druckform/tests/fixtures/templates/colorref/{template.yaml,components/swatch.ts}`, `.../colordrift/{template.yaml,components/swatch.ts}`
- Test: `packages/druckform/tests/unit/style-compiler.test.ts`, `tests/integration/doctor.test.ts`, `tests/unit/composer-document.test.ts`

**Interfaces:**
- Produces: `export function colorName(name: string, colors: Record<string, string>): string` in `src/style/compiler.ts` — returns `` `druck${capitalize(name)}` ``; throws `Error("Unknown colour token '<name>'; defined colours: <comma-separated keys or (none)>")` when `name` is not a key of `colors`.
- Produces: `RenderCtx.color(name: string): string` (required member, JSDoc: bare xcolor name for tcolorbox keys, `\rowcolor`, `druckX!20` mixes).

Fixture `colorref`: `extends: base`, `components: { swatch: { source: components/swatch.ts } }`; `swatch.ts` schema `{ bg: tokenRef("accent") }`, renders `` `\\colorbox{${ctx.color("accent")}}{x}` `` and uses no `ctx.token`.

- [ ] **Step 1: Write failing tests:**
  - compiler: `colorName("calloutBg", { calloutBg: "#fff" }) === "druckCalloutBg"`; `colorName("nope", { accent: "#000" })` throws `/Unknown colour token 'nope'; defined colours: accent/`; `colorName("blockgap", {})` throws.
  - composer: with style colours `{ accent: "#111111" }`, a component calling `ctx.color("accent")` yields `druckAccent` — use fixture `colorref` with doc `::swatch`; expect tex toContain `\colorbox{druckAccent}{x}`.
  - doctor: `doctorCommand("colorref", true)` → `ok: true`, no finding mentioning `swatch`.
  - doctor: fixture `colordrift` (same as `colorref`, but `swatch.ts` uses `ctx.color("warning")` and declares only `accent`) → finding `/token 'warning'/`.
- [ ] **Step 2: Run** those tests — expect FAIL.
- [ ] **Step 3: Implement:** `colorName` in compiler.ts; `color` in composer `baseCtx` as `(n) => colorName(n, styleConfig.tokens.colors ?? {})`; doctor's shell ctx `color` validates against `resolved.style?.tokens.colors ?? {}`; doctor's TS scan regex becomes `/(?:ctx\.(?:token|color)|tokenRef)\(\s*["']([^"']+)["']\s*\)/g`; `testCtx` gets `color: (n) => \`druck${cap(n)}\`` (non-validating). Test files that build a bare `RenderCtx` literal need no change (tests are not type-checked) unless they call `color`.
- [ ] **Step 4: Run** the tests — expect PASS; then `pnpm vitest run tests/integration/doctor.test.ts` fully green (bundled `base` still `findings: []`).
- [ ] **Step 5: Commit** `feat(sdk): ctx.color returns the bare colour name of a style token`.

---

### Task 3: Declarative `type: color`, docs, changeset

**Files:**
- Modify: `packages/druckform/src/component/declarative.ts:8-90`
- Modify: `claude-plugin/skills/druckform-authoring/SKILL.md:116-121,136,151`, `docs/extending-druckform.md` (where `ctx.token` / token params are explained)
- Create: `.changeset/alias-resolution-color-helper.md`
- Test: `packages/druckform/tests/unit/component-declarative.test.ts`

**Interfaces:**
- Consumes: `RenderCtx.color` (Task 2).
- Produces: `ParamSpec.type: "string" | "token" | "color"`.

- [ ] **Step 1: Write failing tests** (ctx literal gains `color: (n) => colorName(n, { accent: "#000", calloutBg: "#eee" })`):
  - param `bg: { type: color, default: calloutBg }`, emits `\begin{tcolorbox}[colback={{bg}}]…` → render `{}` contains `colback=druckCalloutBg`; `def.requiredTokens` has `calloutBg`.
  - render `{ bg: "accent" }` → `colback=druckAccent`.
  - render `{ bg: "nope" }` throws `/Unknown colour token 'nope'/`.
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/component-declarative.test.ts` — expect FAIL.
- [ ] **Step 3: Implement:** `color` params are handled exactly like `token` params (default = token name, added to `requiredTokens`, zod string default) except substitution uses `ctx.color(value)`. Also accept `color` wherever the doctor/`components` listing switches on param type (grep `"token"` in `src/` for such switches).
- [ ] **Step 4: Run** the test file — expect PASS.
- [ ] **Step 5: Docs.** SKILL.md "color name vs. switch macro": replace the hand-built `druck<Name>` advice with `ctx.color("accent")` → `druckAccent`, plus a short TS tcolorbox example (`colback=${raw(ctx.color("calloutBg"))}` with `tokenRef("calloutBg")` in the schema) and the declarative form (`bg: { type: color, default: calloutBg }`); add `color` to the param-type line (136) and interpolation line (151). Add a short note that an `extends` alias follows the final parent, so a child overriding `callout` need not re-declare aliases. Mirror both points in `docs/extending-druckform.md`.
- [ ] **Step 6: Changeset** `.changeset/alias-resolution-color-helper.md`, `"@druckform/core": minor`, two bullets: aliases follow an overridden parent; new `ctx.color()` / `type: color`.
- [ ] **Step 7: Verify** `pnpm -w build` and `pnpm vitest run` in `packages/druckform` — all green.
- [ ] **Step 8: Commit** `feat(component): declarative type: color param; document ctx.color and alias resolution`.
