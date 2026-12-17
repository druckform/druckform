# Kit Projects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A folder with a `druckform.yaml` is a project with its own template, style, templates and components, and `druck render offer.md` is enough to render in it.

**Architecture:** `src/project/project.ts` finds and reads `druckform.yaml`. `loadCatalog({ projectFrom })` is the only place that calls it, and the result travels as `catalog.project`. Project components are a layer in the resolver between the kits and the rest of the template chain. The CLI turns the short form into the existing arguments; the Docker relay only adds mounts.

**Tech Stack:** TypeScript 6, yargs, js-yaml 5, vitest 5, Biome 2, pnpm 9.

**Spec:** `docs/superpowers/specs/2026-12-17-kit-projects-design.md`

## Global Constraints

- Branch `feat/kit-projects`, pull request into `kits`, never into `main`. This work must not be released before step 3.
- Both keys of `druckform.yaml` (`template`, `style`) are optional; an empty file is valid; unknown keys are an error that lists the known ones; paths are relative to `druckform.yaml`.
- Template, weakest to strongest: `base`, project, document, `--template`. Style: kit defaults, template, project, `--style`.
- Documents outside a project give the same output as before, except for the two breaking changes: the default of `--assets`, and `base` for a document without a template.
- With `--json`, stdout is always one valid JSON document, also on errors.
- No `use:` in `druckform.yaml`, no `druck trust`, no kits from local folders.
- Specs, docs, tests and commits never mention a client or where a request came from.
- In tests, unset environment variables with `Reflect.deleteProperty`. Never commit `docs/comments.md`; stage files by explicit path.
- Before every commit, from the repo root: `pnpm biome check .` and `pnpm -w build`. One test file: `pnpm --filter @druckform/core exec vitest run <file>`. Whole suite: `pnpm --filter @druckform/core test` (it checks coverage, so it fails for a single file).

## Review Focus

1. `druck render offer.pdf`, or any document whose default output is the document itself: an error, and the file is unchanged (Task 5).
2. `--style` and the project's style both name diagram themes: each theme file is found next to the style that names it (Task 2).
3. A mistyped document path with the Docker engine: the clear error, and Docker does not create the missing folder (Task 6).
4. An empty `template:` in the frontmatter counts as no template, so the project's applies (Task 2).
5. `preview-component --watch` in a project without `components/` or `templates/` does not crash (Task 4).

## Files

| File | Responsibility |
|---|---|
| `src/project/project.ts` (new) | Find, read and check `druckform.yaml` |
| `src/project/components.ts` (new) | Project components as resolver entries, and their clash errors |
| `src/kit/ref-types.ts` (new) | Reference type rules, moved out of `src/kit/merge.ts` |
| `src/commands/external-style.ts` (new) | Project style plus `--style`, and where each diagram theme lives |
| `src/commands/document-args.ts` (new) | Short form of `render` and `lint` to paths |
| `src/engine/project-mounts.ts` (new) | Folders Docker needs for the project |

All paths below are relative to `packages/druckform` unless they start with `docs/`, `tests/e2e/`, `.github/`, `.changeset/` or `claude-plugin/`.

---

### Task 1: `druckform.yaml` and project templates

**Files:**
- Create: `src/project/project.ts`, `tests/unit/project.test.ts`
- Modify: `src/template/loader.ts` (`loadAllTemplates`), `src/template/catalog.ts`
- Modify: `.github/workflows/ci.yml`, `.github/workflows/cli-docker-e2e.yml`, `.github/workflows/docker-build-test.yml`

**Interfaces:**
- Produces:

```ts
// src/project/project.ts
export interface Project {
  dir: string;        // absolute folder of druckform.yaml
  file: string;       // absolute path of druckform.yaml
  template?: string;
  stylePath?: string; // absolute
}
/** A problem in druckform.yaml or the project's components, for the project's author to fix. */
export class ProjectError extends Error {}
export function findProjectFile(startDir: string): string | undefined; // nearest regular file, upwards
export function loadProject(file: string): Project;                    // throws ProjectError

// src/template/loader.ts: later folders win for equal names
export function loadAllTemplates(bundledDir: string, ...userDirs: Array<string | undefined>): Map<string, TemplateEntry>;

// src/template/catalog.ts
export interface Catalog { templates: …; kits: …; project?: Project }
export function loadCatalog(opts?: { userTemplatesDir?: string; kitDirs?: string[]; projectFrom?: string }): Catalog;
```

- [ ] **Step 1: Write failing tests** in `tests/unit/project.test.ts`, using temp folders and `writeFiles` from `tests/helpers/temp-kit.ts`:
  - `findProjectFile` from `a/b/c` returns `a/b/druckform.yaml` when both `a` and `a/b` have one; skips a folder named `druckform.yaml`; returns `undefined` when there is none.
  - `loadProject` on an empty file equals `{ dir, file }`; on `template: acme\nstyle: ../brand.yaml\n` gives `template: "acme"` and the absolute `stylePath`.
  - Each of these throws `ProjectError` with exactly this message, where `<file>` is the absolute path:

```
kits: {}          → <file>: unknown key 'kits'. Allowed: 'template', 'style'.
template: [a]     → <file>: 'template' must be the name of a template.
style: 3          → <file>: 'style' must be the path of a style file.
- a               → <file> must contain keys such as `template: report`.
template: "a      → starts with "<file> is not valid YAML: "
```

  - `loadCatalog({ projectFrom: "<project>/2026" })` has `project.dir` equal to the project and the template `acme` from its `templates/acme`, with origin `"user"`.
  - The same template name in `DRUCKFORM_TEMPLATES_DIR` and the project: the entry's `dir` is the project's. A name only in `DRUCKFORM_TEMPLATES_DIR` is still there.
  - `loadCatalog()` without `projectFrom` has no `project`, even when the current folder is in one.
- [ ] **Step 2: Run** `pnpm --filter @druckform/core exec vitest run tests/unit/project.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Do not check in `loadProject` that the style exists, so `templates` and `new` work without it; Task 2 reports it. `null` values count as absent.
- [ ] **Step 4: Run the test file, then the whole suite.** Expected: PASS.
- [ ] **Step 5: CI.** In the three workflows, change every `branches: [main]` to `branches: [main, kits]`. Leave `release.yml` unchanged. Check with `grep -n "branches:" .github/workflows/*.yml`: only `release.yml` still has `[main]`.
- [ ] **Step 6: Commit** `feat: read druckform.yaml and the project's templates`.

---

### Task 2: Documents use their project

**Files:**
- Create: `src/commands/external-style.ts`, `tests/integration/project.test.ts`
- Modify: `src/commands/resolve-document.ts`, `render.ts`, `lint.ts`, `preview-component.ts` (call only), `src/parse/parser.ts` (`parseDocument`), `src/sdk/types.ts`, `prerenderDiagrams` and its callers
- Modify: existing tests that expect "No template specified"

**Interfaces:**
- Consumes: `loadCatalog({ projectFrom })`, `Project`, `ProjectError`.
- Produces:

```ts
// src/commands/external-style.ts
export interface DiagramThemeDirs { mermaid: string; plantuml: string }
export interface ExternalStyle {
  style?: StyleConfig;                                  // project's, with --style merged on top
  themeDirs: (fallback: string) => DiagramThemeDirs;
}
export function loadExternalStyle(stylePath: string | undefined, project: Project | undefined): ExternalStyle;

// resolveForDocument now returns { resolved; external: ExternalStyle } | { error: Finding }
// renderToFile and prerenderDiagrams take DiagramThemeDirs instead of the single folder
// LintContract and RenderContract get: project?: string   (absolute path of druckform.yaml)
```

- [ ] **Step 1: Write failing tests** in `tests/integration/project.test.ts`. Copy the Tectonic mock and the `run` helper from `tests/integration/use-kits.test.ts` into `tests/helpers/run-command.ts` and use it in both files. The mock itself must stay in each test file (`vi.mock` is hoisted). Cases, for `renderCommand` unless noted:
  - Template precedence, one test per row, with a distinct marker in each template's `document` component: nothing set → `base`; project only; project and document; project, document and `-t`; empty `template:` in the document → the project's.
  - Style precedence for one colour, read from the composed LaTeX: template only; plus project; plus `--style`.
  - The contract of `render` and `lint` has `project` equal to the absolute path, also when the document has lint errors. Outside a project the key is absent.
  - In text mode both print `project: <path>` to stderr, before the profile line.
  - A clash of two kits over a token gives no warning when the project's style sets that token.
  - `druckform.yaml` with an unknown key: exit code 1, one finding with component `project`, for both commands.
  - `style: missing.yaml`: exit code 1, one finding with component `style` and the message `<druckform.yaml>: the style file '<absolute path>' does not exist.`
  - An invalid project style: message starts with `<absolute style path>: `.
  - A missing document: exit code 1 and one finding with component `document` and the message `Document not found: <path as given>`; a folder instead of a document: `<path as given> is a folder, not a document.` Both commands, with and without JSON.
  - Diagram themes: unit test of `themeDirs("/fallback")` for: no style; `--style` without `diagrams` → its folder, as today; project style with `plantuml` and `--style` with `mermaid` → each its own folder; both with `mermaid` → that of `--style`.
- [ ] **Step 2: Run the file.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The template name is `templateArg || doc.frontmatter.template || project?.template || "base"`. When the missing template comes from the project, the message is `Template not found: '<name>' (named in <druckform.yaml>)`.
  - `render` and `lint` pass `projectFrom: path.dirname(path.resolve(inFile))`.
  - `resolveErrorFinding` maps `ProjectError` to component `project`.
  - `parseDocument` turns `ENOENT` and `EISDIR` of the main document into `DocumentError`.
  - `themeDirs`: for each of `mermaid` and `plantuml`, the folder of `--style` when it sets that key, else of the project's style when it does, else the folder of `--style`, else `fallback`.
- [ ] **Step 4: Update tests for the old behaviour.** A document without a template now renders with `base`; keep each test and assert the new result.
- [ ] **Step 5: Run the whole suite.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: documents take template and style from their project`.

---

### Task 3: Project components

**Files:**
- Create: `src/project/components.ts`, `src/kit/ref-types.ts`, `tests/unit/project-components.test.ts`
- Modify: `src/kit/merge.ts` (move `ENGINE_REF_TYPES`, `collectKitRefTypes`, `kitRefKind` out), `src/kit/loader.ts` (share the reserved name check), `src/template/resolver.ts`, `src/template/merged-entry.ts`, `src/commands/resolve-document.ts`

**Interfaces:**
- Consumes: `Project`, `ProjectError`, `catalog.project`.
- Produces: `resolveTemplate(name, templates, { kits, use, externalStyle, project?: Project })`; `class ProjectClashError extends ProjectError` in `src/project/components.ts`, thrown when a project component clashes with an active kit.

- [ ] **Step 1: Move the reference type code** to `src/kit/ref-types.ts` without changing it. Run the whole suite. Expected: PASS. Commit `refactor: move reference type rules out of merge.ts`.
- [ ] **Step 2: Write failing tests** in `tests/unit/project-components.test.ts`:
  - `components/signature.component.yaml` is in `resolved.components` with `base`, with a project template and with a template from `DRUCKFORM_TEMPLATES_DIR`, without `use:`. Its `templateDir` is the project folder and it has no `kit`.
  - Order of `Object.keys(resolved.components)`: `base`, kit, project, then new components of the template.
  - A TypeScript component in the project's `components/` loads and renders.
  - A template alias `extends: signature` works.
  - Exact errors, with `<path>` the absolute component file:

```
callout        → The project component 'callout' (<path>) has the name of a component of 'base'. Rename it, or redraw 'callout' in a project template.
finding + use: [consulting]
               → The project component 'finding' (<path>) has the name of a component of the active kit '@druckform/consulting-kit'. Give the kit a prefix, e.g. `use: [{ kit: "@druckform/consulting-kit", prefix: kit2 }]`, or delete the project component and redraw the kit's under `overrides` in a template.
terms, also in template acme (as a file, with `source`, with `extends`, and as `terms: null`)
               → The project component 'terms' (<path>) has the name of a component of the template 'acme'. Rename one of them.
block:table, document, include
               → The project component '<name>' (<path>) uses a name that is reserved by druckform. Choose another name.
```

  - With `prefix: c` for the kit, the project's `finding` and the kit's `c-finding` both exist.
  - Reference types: the project's type works in `:ref{kind=…}`. `ref: fig` is an error that names the component and says to choose another `ref`. The same type in the project and an unprefixed kit is a `ProjectClashError` that tells the author to give the kit a prefix or to rename the `ref`; with a prefix it works. Two project components may share a type, as in a kit.
  - Without a project, `resolved` is deeply equal to the result of the same call before this task's change (existing snapshots and suites cover this; add none).
- [ ] **Step 3: Run the file.** Expected: FAIL.
- [ ] **Step 4: Implement.** Read the files with `scanComponentFiles({ dir: project.dir, config: {} })`, so `block:*` names are seen and rejected. Add the entries in the resolver directly after the kits' at the end of the `base` round. For every later template in the chain, check discovered files and all keys of `components:` against the project's names before they are registered. Use the same list of reserved names as `checkComponentNames` in `src/kit/loader.ts`.
- [ ] **Step 5: Integration.** In `tests/integration/project.test.ts` add: a document in a project renders `:::signature`; `lint` reports a missing required param of it; a colour that the component needs is an error without it and passes when only the project's `style` sets it. Pass `catalog.project` from `resolveForDocument`.
- [ ] **Step 6: Run the whole suite.** Expected: PASS.
- [ ] **Step 7: Commit** `feat: components for all documents of a project`.

---

### Task 4: Commands without a document

**Files:**
- Modify: `src/commands/templates.ts`, `components.ts`, `kit-list.ts`, `doctor.ts`, `preview-component.ts`, `scaffold.ts`, `src/cli.ts` (`new`)
- Test: `tests/integration/project.test.ts`, `tests/unit/scaffold.test.ts`

**Interfaces:**
- Produces: the options of these commands get `cwd?: string` (default `process.cwd()`), passed on as `projectFrom`. `newTemplate` and `newComponent` get `cwd?: string`; `newComponent`'s `template` becomes optional.

- [ ] **Step 1: Write failing tests:**
  - From a subfolder of the project, `templates` lists `acme`, and `components -t base` lists `signature`.
  - `components -t acme --use a,b` and `doctor` give no token clash warning when the project's style sets the token.
  - `preview-component --name signature -t acme` renders with the project's style, and `--style` wins over it. A project style with a diagram theme is found next to that file.
  - `doctor -t acme` reports a template component that clashes with a project component.
  - `doctor -t acme`, where `acme` overrides `finding` of `consulting` and the project has its own `finding`: no clash is reported, and the override is still checked (make it incompatible and expect that finding). `doctor -t acme --use consulting` reports the clash.
  - Watch folders: export `watchDirs(catalog: Catalog): string[]` from `preview-component.ts`. In a project with only `templates/` it contains that folder, not the project folder itself and nothing that does not exist. The project folder must not be watched, because the preview PDF may be written there.
  - `newTemplate` from a subfolder writes to `<project>/templates/<name>/`, also when `DRUCKFORM_TEMPLATES_DIR` is set. `newComponent` without `template` writes to `<project>/components/<name>.ts` (or `.component.yaml`), creating the folder; with `template`, into that project template.
  - Outside a project, `newComponent` without `template` throws `--template is required outside a project (a folder with a druckform.yaml).` The other scaffold tests pass unchanged.
- [ ] **Step 2: Run both files.** Expected: FAIL.
- [ ] **Step 3: Implement.** In `resolveWithKits` in `doctor.ts`, treat `ProjectClashError` like `KitClashError`, and when no attempt with one unprefixed kit succeeds, try once with every kit prefixed.
- [ ] **Step 4: Run the whole suite.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: all commands know the project`.

---

### Task 5: Short `render` and `lint`

**Files:**
- Create: `src/commands/document-args.ts`, `tests/unit/document-args.test.ts`, `tests/integration/cli-short.test.ts`
- Modify: `src/cli.ts`

**Interfaces:**
- Produces:

```ts
export interface DocumentArgs { document?: string | undefined; in?: string | undefined; out?: string | undefined; assets?: string | undefined }
/** Throws an Error with a message for the user. */
export function inputPath(args: Pick<DocumentArgs, "document" | "in">): string;
export function renderPaths(args: DocumentArgs): { in: string; out: string; assets: string };
```

- [ ] **Step 1: Write failing unit tests:**

```
{ document: "2026/offer.md" }              → in "2026/offer.md", out "2026/offer.pdf", assets "2026"
{ document: "offer.md" }                   → out "offer.pdf", assets "."
{ in: "a/b.markdown" }                     → out "a/b.pdf"
{ document: "v1.2 offer.md" }              → out "v1.2 offer.pdf"
{ document: "notes" }                      → out "notes.pdf"
{ document: "a.md", out: "dist/x.pdf", assets: "img" } → unchanged out and assets
{ document: "a.md", in: "a.md" }           → Error: Name the document once: either `druck render a.md` or `--in a.md`.
{}                                         → Error: Name the document, e.g. `druck render offer.md`.
{ document: "offer.pdf" }                  → Error: The PDF would replace the document offer.pdf. Name another file with --out.
{ in: "a.md", out: "./a.md" }              → the same error for a.md
```

  For `lint`, the first two errors say `druck lint`; give `inputPath` a second parameter `command: "render" | "lint"`, and have `renderPaths` pass `"render"`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** both functions. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Write failing CLI tests** in `tests/integration/cli-short.test.ts`. Start `dist/cli.js` as `tests/integration/version.test.ts` does, and run `pnpm -w build` before each run of this file:
  - `lint offer.md --json` and `lint --in offer.md --json` give the same JSON.
  - `lint` with both forms, and `lint` without a document: exit code 1, the message on stderr, no stack trace.
  - `render missing.md --engine local --json`: exit code 1, stdout parses as JSON.
  - When `tectonic` is installed: the folder from the spec's "Intent" renders with `render <path> --engine local` from the project folder, from `2026/` and from outside the project, and writes `2026/offer.pdf`.
- [ ] **Step 6: Implement in `src/cli.ts`:** `render [document]` and `lint [document]` with a string positional; `--in` and `--out` no longer required; `--assets` without a default, described as "Folder of the images (default: the document's folder)". Report errors of the two functions through yargs `.check()`, so they look like other usage errors.
- [ ] **Step 7: Run `pnpm -w build`, then the whole suite.** Expected: PASS.
- [ ] **Step 8: Commit** `feat!: short form of render and lint`.

---

### Task 6: Docker

**Files:**
- Create: `src/engine/project-mounts.ts`, `tests/unit/project-mounts.test.ts`
- Modify: `src/engine/run.ts`, `src/engine/docker-relay.ts` (`MountSpec.extraDirs?: string[]`), `src/cli.ts`, `tests/unit/run-engine.test.ts`
- Modify: `tests/e2e/in-container.sh`; create `tests/e2e/fixtures/project/`

**Interfaces:**
- Consumes: `findProjectFile`, `loadProject`.
- Produces: `projectMountDirs(startDir: string): string[]`, the project folder and the folder of its style file; `[]` without a project. It never throws: with an invalid `druckform.yaml` it returns the project folder, and the container reports the error.

- [ ] **Step 1: Write failing unit tests** for `projectMountDirs` (no project, project, style outside the project, invalid file) and for `runWithEngine` with the Docker engine:
  - A document in a subfolder of a project mounts the project folder under the same path.
  - Without `paths.in` (`preview-component`), the project is searched from `cwd`.
  - A missing document calls `local` and does not start Docker. Existing tests that name a document which does not exist now create it in a temp folder.
  - The arguments after the image name are still the user's own, short form included.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run the whole suite.** Expected: PASS.
- [ ] **Step 5: e2e.** The fixture is the folder from the spec's "Intent": `druckform.yaml` with `template: acme` and `style: brand.yaml`, a project template, a YAML component, and an image next to `2026/offer.md`. Add a section to `in-container.sh`, after the one for the custom template and with `DRUCKFORM_TEMPLATES_DIR` unset, that copies it to a writable folder and runs `druck render` with only the document from the project folder, from `2026/` and from a folder outside, using `assert_pdf` each time. Remove the PDF between runs. Assert with `pdftotext` that the component's text is in the PDF.
- [ ] **Step 6: Run** `./tests/e2e/run-e2e.sh druckform:kit-projects; echo "exit $?"` from the repo root. Expected: `=== E2E passed ===` and `exit 0`. Remove the image afterwards.
- [ ] **Step 7: Commit** `feat: projects work with the Docker engine`.

---

### Task 7: Documentation and changeset

**Files:**
- Modify: `docs/authoring.md`, `docs/extending-druckform.md`, `docs/migrating-to-directive-syntax.md`, `README.md`, `packages/druckform/README.md`
- Modify: `claude-plugin/skills/druckform/SKILL.md`, `claude-plugin/skills/druckform-authoring/SKILL.md`
- Create: `.changeset/kit-projects.md` (minor, `@druckform/core`)

- [ ] **Step 1: `docs/authoring.md`:** a section "Projects" with the example folder, the two keys, how the project is found, both precedence rows, and project components with the three clash rules. Use the short `render` and `lint` in the examples.
- [ ] **Step 2: `docs/extending-druckform.md`:** the CLI table (`[document]`, defaults of `--out` and `--assets`, `new` in a project), the identity mounts, discovery and precedence of template folders, and the walkthrough near the end, which starts with a project instead of `export DRUCKFORM_TEMPLATES_DIR`. Keep the variable documented as still supported.
- [ ] **Step 3: Skills and READMEs:** recommend a project for own templates and components, and the short `render`. In `druckform/SKILL.md` correct the default of `--assets`. Both skills say that a project's TypeScript components run when a document in it is rendered, so a folder from someone else should be checked first.
- [ ] **Step 4: Changeset:** what a project is, the short commands, and under "Breaking changes": `--assets` defaults to the document's folder instead of the current one (pass `--assets .` for the old behaviour); a document without a template renders with `base` instead of failing; a `druckform.yaml` that already exists for another purpose is read.
- [ ] **Step 5: Try it.** Run every command of the new "Projects" section in a temp folder with the built CLI. Expected: each works as written. Check `grep -rn "default \`\.\`\|default \`\"\.\"\`" docs claude-plugin README.md packages/druckform/README.md` for leftovers of the old `--assets` default.
- [ ] **Step 6: Run** `pnpm biome check .`, `pnpm -w build` and the whole suite. Expected: PASS.
- [ ] **Step 7: Commit** `docs: projects and short commands`.
