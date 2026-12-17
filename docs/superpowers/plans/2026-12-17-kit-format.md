# Kit Format, `use:` and Reference Types Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any template can be combined with the consulting components through `use: [consulting]`, because components now come in kits.

**Architecture:** Kits are a layer between `base` and the rest of the template chain inside `resolveTemplate`. One catalog module finds templates and kits for every command. Reference types are collected from component metadata instead of a fixed list in `ref`.

**Tech Stack:** TypeScript 6, zod 4, vitest 5, Biome 2, js-yaml 5. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-17-kit-format-design.md` (context: `2026-12-17-kits-overview.md`)

## Global Constraints

- Only bundled kits are available to users. No kit loading from outside, no `druckform.yaml`, permissions, sandbox or version checks.
- The official short name `x` means `@druckform/x-kit`.
- LaTeX output of existing documents does not change.
- `COMPONENT_CONTRACT_VERSION` becomes `"3"`.
- No new LaTeX packages (offline Docker image).
- No client or customer context in code, tests, docs or commits.
- Paths below are relative to `packages/druckform/` unless they start with `docs/`, `claude-plugin/`, `tests/e2e/`, `docker/`, `Dockerfile` or `.changeset/`.
- Single test file: `pnpm exec vitest run <file> --coverage.enabled=false` in `packages/druckform`. Before each commit, from the repo root: `pnpm biome check .` and `pnpm -w build`.
- Stage files by explicit path. Never stage `docs/comments.md`.

## Review Focus

1. A kit alias of a `base` component when the template restyles that base component: the alias follows the restyle. (Task 5)
2. A prefixed kit whose components nest (`finding` with `impact`): prefixed names work at every level and the kit's aliases still resolve. (Task 5)
3. `use:` inside an included file: ignored with the existing frontmatter warning, and the unknown-component error still shows the hint. (Task 7)
4. Malformed `use:` (a map without `kit`, an empty prefix, a prefix with spaces): one clear error with no stack trace, also with `--json`. (Task 7)
5. A custom `figure` or `block:table` written before this change, without `meta.ref`: `:ref` to it still works. (Task 3)

---

### Task 1: Every component gets its own context

Inline components and `block:*` elements currently receive the context of the `document` shell, so `ctx.templateDir` and `ctx.asset` point to the wrong template.

**Files:**
- Modify: `src/latex/tokens-to-latex.ts` (`EmitOpts`, `block()`, inline directive branch), `src/latex/composer.ts` (both places that build `EmitOpts`)
- Test: `tests/unit/component-context.test.ts`

**Interfaces:**
- Produces: `EmitOpts.ctxFor?: (entry: ResolvedComponentEntry) => RenderCtx`. When absent, `opts.ctx` is used, so existing direct callers keep working.

- [ ] **Step 1: Write the failing tests.** A parent template in a temp dir has an inline component `wh` and a `block:hr`, both returning `ctx.templateDir`; a child template overrides only `document`.

```ts
it("gives an inline component the folder of its own template", () => { expect(tex).toContain(`WH=${parentDir}`); });
it("gives a block element the folder of its own template", () => { expect(tex).toContain(`HR=${parentDir}`); });
it("keeps resolveSection relative to the file being rendered", () => {
  // inline component in an included file calls ctx.resolveSection("#local") for a heading in that file
  expect(tex).toMatch(/SEC=sec:\d+/);
});
```

- [ ] **Step 2: Run them.** Expected: the first two FAIL, showing the child's folder. The third passes and guards the change.
- [ ] **Step 3: Implement.** `composer.ts` passes `ctxFor: (entry) => ctxFor(entry, node.sourceFile)`, and the same for the chart cell options.
- [ ] **Step 4: Run** this file, `composer-*.test.ts` and `tokens-to-latex.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `fix: give inline and block components their own template folder`

---

### Task 2: Lint checks inline components

**Files:**
- Modify: `src/commands/lint.ts` (`lintNodes`)
- Test: `tests/integration/lint.test.ts`

**Interfaces:**
- Consumes: `walkInline(node, visit)` from `src/parse/inline-walk.ts`
- Produces: findings `Unknown component '<name>'` for inline directives, with file and line

- [ ] **Step 1: Write the failing tests** (document text → findings):

```ts
":nope[x]"                  → [{ severity: "error", component: "nope", message: expect.stringContaining("Unknown component 'nope'"), line: 1 }]
":ref[a]{show=wrong}"       → one error with component "ref"
":callout[x]"               → one error: "Component 'callout' cannot be used inline"
":raw[x]{format=latex}", ":term[API]", "`:nope[x]`", "10:30" → no errors
```

- [ ] **Step 2: Run.** Expected: the first three FAIL with no findings.
- [ ] **Step 3: Implement** in `lintNodes` for `text` nodes. Share the parameter check with the block branch. Skip the reserved inline directives the emitter handles itself.
- [ ] **Step 4: Run** `lint.test.ts`, then `druck lint` on both e2e fixtures. Expected: PASS, and no new errors for the fixtures.
- [ ] **Step 5: Commit** `fix: lint reports unknown and invalid inline components`

---

### Task 3: Reference types

**Files:**
- Modify: `src/sdk/types.ts`, `src/component/typescript.ts`, `src/component/declarative.ts`, `src/latex/composer.ts`, `src/template/resolver.ts`, `src/commands/{components,doctor,lint}.ts`, `templates/base/components/{ref,figure,block-table}.ts`, `templates/consulting/components/finding.ts`, `tests/helpers/render-component.ts`
- Test: `tests/unit/reference-types.test.ts`, `tests/integration/list-components-rich.test.ts`

**Interfaces:**
- Produces:
  - `ComponentMeta.ref?: string` (YAML key `ref:`)
  - `RenderCtx.label(id: string): string` and `RenderCtx.refTypes: readonly string[]`
  - `ResolvedComponentEntry.refType?: string` (effective type; Task 5 adds the prefix) and `ResolvedComponentEntry.replaces?: ComponentDef` (the definition an override replaced)
  - `ResolvedTemplate.refTypes: string[]`: all `refType` values plus `fig`, `tab` and `section`
  - `ComponentsContract.components[].ref?: string`
  - `testCtx()` gains `label: (id) => "test:" + sanitizeLabelId(id)` and `refTypes: ["fig", "tab", "section", "finding"]`

- [ ] **Step 1: Write the failing tests.**

```ts
expect(tex(":ref[a b]")).toContain("\\ref{fig:a-b}");
expect(tex(":ref[F-01]{kind=finding}", "consulting")).toContain("\\ref{finding:F-01}");
expect(() => tex(":ref[F-01]{kind=finding}", "base")).toThrow(/Unknown reference type 'finding'.*fig, section, tab/);
expect(lint(":ref[x]{kind=nope}", "base")).toContainEqual(expect.objectContaining({ severity: "error", component: "ref" }));
// YAML component with `ref: clause`, param id, emits "\\label{{{label}}}"
expect(tex('::clause{id="C 1"}')).toContain("\\label{clause:C-1}");
// custom figure without meta.ref: inherits "fig" from the component it replaces
expect(resolved.components.figure.refType).toBe("fig");
expect(() => ctxOfComponentWithoutRef.label("x")).toThrow(/does not declare a reference type/);
```

Plus: `components --json` shows `ref: "finding"` for `finding` and `contractVersion: "3"`.

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** In `ref.ts`, `kind` becomes `z.string().default("fig")` and is checked against `ctx.refTypes`. `ctx.label` returns `<refType>:<sanitizeLabelId(id)>`. An override with `source` takes `refType` from its own `meta.ref`, otherwise from `replaces`. Doctor's probe context gets both new fields, and doctor accepts the slot `{{label}}` only when the component has `ref:` and a param `id`. Lint checks `kind` for `ref` and its aliases, including defaults.
- [ ] **Step 4: Run** the new file, `finding-component`, `figure-component`, `block-table-attrs`, `table-findings`, `link-findings`, `exports` and `list-components-rich`. Expected: PASS. Update `finding-component.test.ts` only where it builds a context by hand.
- [ ] **Step 5: Commit** `feat: components declare their own reference types`

---

### Task 4: Template rules

**Files:**
- Modify: `src/template/loader.ts`, `src/template/resolver.ts`, `src/commands/scaffold.ts`, `tests/e2e/fixtures/templates/acme/template.yaml`, and the test fixtures and tests that break a rule
- Test: `tests/unit/template-rules.test.ts`, `tests/unit/component-tombstone.test.ts`

- [ ] **Step 1: Write the failing tests.**

```ts
resolve("no-extends")                    → /Template 'no-extends' must extend 'base'/
resolve("child of no-extends")           → /must extend 'base'/
resolve("removes callout")               → /cannot remove 'callout': it is a component of 'base'/
resolve("removes parent's own 'promo'")  → components.promo is undefined
load(user template named "base")         → /'base' is the built-in template.*choose another name/
newTemplate({ name: "x" })               → file contains "extends: base"
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** The `extends` rule lives in `resolveTemplate`, so `druck templates` can still list a broken template.
- [ ] **Step 4: Adapt existing tests.** Where a fixture removes a base component to test removal or alias behaviour, give a parent template its own component and remove that one, so the test keeps its purpose. In the e2e `acme` template, replace `callout: null` with a component removed from a parent, or delete the line if nothing asserts it.
- [ ] **Step 5: Run the full suite.** Expected: PASS.
- [ ] **Step 6: Commit** `feat!: templates always extend base and keep its components`

---

### Task 5: Load kits and merge them into a template

**Files:**
- Create: `src/kit/loader.ts`, `src/kit/use.ts`, `src/template/catalog.ts`, `tests/fixtures/kits/{alpha,beta,styled}-kit/`
- Modify: `src/template/resolver.ts`, `src/template/discover.ts`, `src/sdk/types.ts`
- Test: `tests/unit/kit-loader.test.ts`, `tests/unit/kit-use.test.ts`, `tests/unit/kit-resolve.test.ts`

**Interfaces:**
- Consumes: `refType`, `refTypes` (Task 3)
- Produces:

```ts
// src/kit/loader.ts
interface KitConfig { tokens?: { colors?: Record<string, string>; spacing?: Record<string, string> }; frontmatter?: FrontmatterSpec; components?: Record<string, ComponentOverrideSpec> }
interface KitEntry { name: string; shortName?: string; version?: string; description?: string; dir: string; config: KitConfig; templates: Map<string, TemplateEntry> }
function loadAllKits(dirs: string[]): Map<string, KitEntry>;                   // key: full name
function findKit(name: string, kits: Map<string, KitEntry>): KitEntry | undefined; // full or short name
// src/kit/use.ts
interface KitUse { kit: string; prefix?: string }
function parseUse(value: FrontmatterValue | undefined): KitUse[];              // throws Error with a user-facing message
// src/template/catalog.ts
interface Catalog { templates: Map<string, TemplateEntry>; kits: Map<string, KitEntry> }
function loadCatalog(opts?: { userTemplatesDir?: string; kitDirs?: string[] }): Catalog; // default: bundled dirs + DRUCKFORM_TEMPLATES_DIR
// src/template/resolver.ts
function resolveTemplate(name: string, all: Map<string, TemplateEntry>, opts?: { kits?: Map<string, KitEntry>; use?: KitUse[] }): Promise<ResolvedTemplate>;
// ResolvedTemplate gains: kits: Array<{ name: string; prefix?: string }>; warnings: Finding[]
// ResolvedComponentEntry gains: kit?: string
```

Fixture kits: `@fixture/alpha-kit` and `@fixture/beta-kit` each define `finding` (type `finding`) and `impact`. Alpha also has the alias `heads-up` (`extends: base.callout`), the token `alphaMark`, and templates `default` and `letter`. `styled-kit` has one template.

- [ ] **Step 1: Write the failing loader and `use` tests.**

```ts
parseUse(undefined) → []          parseUse("consulting") → [{ kit: "consulting" }]
parseUse(["a", { kit: "b", prefix: "p" }]) → [{ kit: "a" }, { kit: "b", prefix: "p" }]
parseUse([{ prefix: "p" }]) → throws /'use' entry needs 'kit'/
parseUse([{ kit: "b", prefix: "" }]), prefix "a b", prefix "1a" → throws /prefix/
parseUse(["a", "a"]) → [{ kit: "a" }]     parseUse(["a", { kit: "a", prefix: "p" }]) → throws /different prefixes/
// a kit that defines document, block:table, callout, or "include" → throws, naming the kit and the component
// kit.yaml with tokens.page, tokens.fonts, the token accent, or the frontmatter field title → throws, naming the key
// a folder without package.json name → throws, naming the folder
catalog.templates.has("@fixture/alpha-kit"), has("@fixture/alpha-kit/letter"), has("@fixture/styled-kit") → true
```

A short name and its full name count as the same kit. That check happens in `resolveTemplate`, where the kits are known.

- [ ] **Step 2: Write the failing resolve tests.**

```ts
use alpha with base and report        → components.finding.kit === "@fixture/alpha-kit"; style has alphaMark
no use                                → components.finding undefined; also when the template is "@fixture/alpha-kit"
use unknown                           → /Kit '@x\/y' is not available/
alpha + beta                          → error names both kits, "finding", and shows `{ kit: "@fixture/beta-kit", prefix: … }`
alpha + beta prefix b                 → components has finding, b-finding, b-impact; refTypes has finding and b-finding;
                                        b-finding renders \label{b-finding:F-1}
template with its own `finding`       → /'finding'.*@fixture\/alpha-kit.*overrides/
template sets alphaMark               → template's value wins, no warning
alpha + kit with another alphaMark    → first wins, one warning naming the token and both kits
template restyles callout             → heads-up uses the restyled source (Review Focus 1)
prefixed kit with alias of own component → resolves to the prefixed component (Review Focus 2)
```

- [ ] **Step 3: Run both.** Expected: FAIL, modules missing.
- [ ] **Step 4: Implement.** Reuse `discoverComponents` for kits. Build each kit's entries with their local names first, then rename them: names get the prefix, and alias targets get it only if they belong to the kit. Insert the kits after `base` in the chain walk. A frontmatter field declared by two kits merges if identical and is otherwise an error.
- [ ] **Step 5: Run** the new tests and `template-resolver.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: kits add components to any template`

---

### Task 6: Template overrides for kit components

**Files:**
- Create: `src/component/compat.ts`
- Modify: `src/sdk/types.ts` (`TemplateConfig.overrides`), `src/template/resolver.ts`, `src/template/discover.ts`, `src/commands/doctor.ts`
- Test: `tests/unit/kit-overrides.test.ts`, `tests/unit/component-compat.test.ts`, `tests/integration/doctor.test.ts`

**Interfaces:**
- Consumes: `KitEntry`, `findKit`, `replaces` (Tasks 3 and 5)
- Produces: `TemplateConfig.overrides?: Record<string, Record<string, ComponentOverrideSpec>>` (kit name → component), `compareDefs(original: ComponentDef, override: ComponentDef): string[]`

- [ ] **Step 1: Write the failing tests.**

```ts
// resolver
kit active            → override's source; kit and refType stay the kit's
kit active, prefix p  → p-finding uses the override
kit not active        → no finding component, no error; the override file is not registered as the template's own
defaults only         → kit source, merged defaults
override of a component the kit lacks → /@fixture\/alpha-kit has no component 'nope'/
// compareDefs, each returns one message
missing param 'title' · missing value 'low' of 'severity' · 'id' is required but was optional · form 'leaf' instead of 'container'
original has no fixed values, override does → "'x' only accepts …"
extra optional param → []
```

Doctor: an override without `title` is an error and exits 1; an override for a kit that isn't available is a warning; a base `callout` override without `variant` is an error.

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Doctor activates every available kit named in the chain's `overrides`, in addition to `--use`, so overrides are always checked.
- [ ] **Step 4: Run** the tests, then `druck doctor` for all bundled templates. Expected: PASS and healthy.
- [ ] **Step 5: Commit** `feat: templates can redraw a kit's components`

---

### Task 7: `use:` in documents and commands

**Files:**
- Create: `src/commands/resolve-document.ts`
- Modify: `src/commands/{render,lint,components,doctor,preview-component,templates}.ts`, `src/cli.ts`, `src/latex/composer.ts`, `src/latex/tokens-to-latex.ts`
- Test: `tests/integration/use-kits.test.ts`

**Interfaces:**
- Consumes: `loadCatalog`, `parseUse`, `resolveTemplate` (Task 5)
- Produces:

```ts
// src/commands/resolve-document.ts
function resolveForDocument(doc: ParsedDocument, templateArg: string | undefined, catalog: Catalog):
  Promise<{ resolved: ResolvedTemplate } | { error: Finding }>;
// src/kit/hint.ts
function unknownComponentHint(name: string, catalog: Catalog, active: ResolvedTemplate["kits"]): string; // "" when no kit has it
```

- [ ] **Step 1: Write the failing tests.**

```ts
render/lint with `use: [consulting]` and `use: consulting`, template base → ok
unknown kit, malformed `use:`        → status "error", one finding with component "use", exit 1, no stack trace, valid JSON
:::finding without use               → "Unknown component 'finding'. It is part of @druckform/consulting-kit: add `use: [consulting]`."
:finding[x] inline, and a :::finding in an included file that has its own `use:` → same hint
kit active with prefix c, :::finding → hint says ":::c-finding"
resolver warnings (token clash)      → in `warnings` of render and in lint findings; lint exits 0 without --strict
components -t report --use consulting --json → contains finding with kit "@druckform/consulting-kit"
preview-component -t report --use consulting --name finding → ok (skipped without tectonic, like the other compile tests)
```

Until Task 8 moves the kit, the tests pass a fixture kit folder; Task 8 switches them to `consulting`.

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Replace the six copies of the `BUNDLED_TEMPLATES` lookup with `loadCatalog`. The composer stays free of the catalog: render checks unknown names before composing, using the same function as lint.
- [ ] **Step 4: Run the full suite.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: documents choose kits with use:`

---

### Task 8: `consulting` becomes a kit

**Files:**
- Create: `kits/consulting/{package.json,kit.yaml}`
- Move: `templates/consulting/components/` → `kits/consulting/components/`
- Modify: `templates/consulting/template.yaml`, `src/template/{loader,resolver}.ts`, `package.json` (`files`), `Dockerfile`, `docs/examples-gallery.md` (paths), tests that name the old path
- Test: `tests/integration/consulting-kit.test.ts`, plus the bundled-token, prewarm and gallery tests

**Interfaces:**
- Produces: kit `@druckform/consulting-kit` (short `consulting`) and the internal `TemplateConfig.legacyUse?: string[]`, honoured only for bundled templates

- [ ] **Step 1: Make the component order stable.** `resolveTemplate` fills `components` in the order the files finish loading, so the preamble order varies between runs. Failing test: with `loadComponent` mocked so the first component loads last, `Object.keys(resolved.components)` still equals the merge order. Then build the record from the awaited array. Commit `fix: stable order of component preambles`.
- [ ] **Step 1b: Before moving anything,** save the LaTeX for `tests/e2e/fixtures/consulting-document.md` as a snapshot in `tests/unit/__snapshots__`.
- [ ] **Step 2: Write the failing tests.**

```ts
template: consulting                          → LaTeX equals the snapshot; one warning containing "use: [consulting]"
template: base + use: [consulting]            → LaTeX equals the snapshot; no warning
template: consulting + use: [consulting]      → same as the first, no clash
user template extends consulting              → finding works
user template with legacyUse                  → ignored
two fixture-kit templates, one overriding finding, same document with use: [consulting] → both compose; with tectonic, both PDFs
  contain the finding title, the resolved ":ref" text "F-01" and a "Findings Summary" entry
npm pack --dry-run --json                     → lists kits/consulting/kit.yaml
```

- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement.** `package.json` of the kit: `name`, `version: "0.0.0"`, `private: true`, `description`. It is not part of the pnpm workspace. The Dockerfile copies `kits/` next to `templates/`. The kit's components come after `base`'s, as they do in the snapshot. If the order still differs, fix the merge order, not the snapshot.
- [ ] **Step 5: Extend** the bundled-token test (`base` and `report`, each with every bundled kit), the prewarm test (kit components) and the gallery test (`TEMPLATE_FOR` becomes `KIT_FOR`).
- [ ] **Step 6: Run the full suite.** Expected: PASS.
- [ ] **Step 7: Commit** `feat: the consulting components are a kit`

---

### Task 9: `druck kit list`, e2e, docs and changeset

**Files:**
- Create: `src/commands/kit-list.ts`, `.changeset/kits.md`
- Modify: `src/cli.ts`, `src/sdk/types.ts` (`KitsContract`), `src/index.ts`, `tests/e2e/in-container.sh`, `tests/e2e/fixtures/consulting-document.md`, `docs/authoring.md`, `docs/extending-druckform.md`, `docs/examples-gallery.md`, `claude-plugin/skills/druckform/SKILL.md`, `claude-plugin/skills/druckform-authoring/SKILL.md`, `claude-plugin/.claude-plugin/plugin.json` (patch version)
- Test: `tests/integration/kit-list.test.ts`

**Interfaces:**
- Produces: `KitsContract { schemaVersion: "1"; kits: Array<{ name: string; shortName?: string; description?: string; components: string[]; templates: string[] }> }`

- [ ] **Step 1: Write the failing test:** `druck kit list --json` contains `{ name: "@druckform/consulting-kit", shortName: "consulting", templates: [] }` with its seven components; plain output has one line per kit.
- [ ] **Step 2: Run** (FAIL), **implement** as a yargs command group `kit` with the subcommand `list`, **run** (PASS).
- [ ] **Step 3: e2e.** The consulting fixture uses `template: base` and `use: [consulting]`; the script renders it without `--template`. Docker isn't available locally, so the CI job is the check.
- [ ] **Step 4: Docs and skills.** Cover kits and `use:`, prefixes, `kit.yaml`, `overrides`, `meta.ref` / `ctx.label` / `{{label}}`, and the template rules. Remove the advice to extend `ref`'s enum and to remove base components. Say that a kit must not change the page through raw LaTeX and should prefix its LaTeX macros. The skills use `druck kit list` and `use:`.
- [ ] **Step 5: Changeset** (`minor`): the feature, both fixes, and a **Breaking changes** list with the four items from the spec's Compatibility section plus contract version 3 and the two new `RenderCtx` fields.
- [ ] **Step 6: Final check:** `pnpm biome check .`, `pnpm -w build`, full test suite, and one real render of the consulting document with `--template report`.
- [ ] **Step 7: Commit** `docs: kits, use: and reference types`
