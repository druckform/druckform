# Kit maintenance (kits step 3c) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `druck kit outdated/update/new/check/pack/prune`, project references to user-wide kits,
`druckform.latex` with a derived Docker image and local Tectonic warm-up, and a no-op `kit add` for
an already installed kit.

**Architecture:** Everything builds on 3b's modules in `packages/druckform/src/kit/install/`. New
code lives in focused modules: `kit/install/update.ts` (outdated/update), `kit/latex-image.ts`
(package set, image name, build, warm-up), `kit/install/known-lockfiles.ts` and `kit/prune.ts`,
and `kit/author/{new,check,pack}.ts`. Docker and Tectonic are reached through injectable runners,
so tests never touch real images or caches.

**Tech Stack:** TypeScript 6, Node 22.13+/26, vitest 5, yargs, js-yaml, node-tar 7, esbuild (3a
bundler), pnpm 9.13.2, Biome 2.

**Spec:** `docs/superpowers/specs/2026-12-30-kit-maintenance-design.md` (approved 2026-12-30).
Builds on `2026-12-18-kit-install-design.md` (3b) and `2026-12-18-kit-restricted-process-design.md` (3a).

## Global Constraints

- All paths below are relative to `packages/druckform/` unless they start with `docs/`, `docker/` or `tests/e2e/`.
- Run tests with `env -u DRUCKFORM_TEMPLATES_DIR pnpm vitest run <file>` from `packages/druckform`.
- Before every commit, from the repo root: `pnpm biome check .` and `pnpm -w build` both exit 0.
- Stage files by explicit path. Never stage `docs/comments.md`.
- Tests never write to the real `~/.druckform`, the real Tectonic cache, or real Docker images; `tests/setup.ts` already sets a per-file `DRUCKFORM_HOME`. Unset env vars with `Reflect.deleteProperty`, never by assigning `undefined`.
- Install scripts never run; npm only through 3b's `npm view` / `npm pack --ignore-scripts` from an empty temp folder with explicit registries; git with 3b's hardening (`protocol.ext.allow=never`, BatchMode ssh only when the user set none).
- An approval stays tied to `<name> <origin>`; a `.tgz` or folder at a new path asks again.
- The user-wide list is `<home>/kits.yaml` + `<home>/kits.lock`; `-g/--global` selects it; outside a project `add` is user-wide and says so.
- LaTeX package names: `^[A-Za-z0-9][A-Za-z0-9-]*$`.
- Image name: `druckform-latex:<16 hex>` = first 16 hex of sha256 over `<base image ID>\n<sorted packages joined by \n>`. Labels `org.druckform.base=<base reference>`, `org.druckform.packages=<comma list>`.
- Base image: `DRUCK_DOCKER_IMAGE` when set, else `defaultImage()` (`ghcr.io/druckform/druckform:<version>`). `DRUCK_DOCKER_PLATFORM` → `--platform`.
- Exact user-facing texts (verbatim from the spec):
  - `Docker is not available, so the LaTeX packages of '<kit>' were not prepared for Docker renders. Run druck kit install when Docker runs.`
  - `The LaTeX packages of your kits are not prepared for Docker; this render downloads them. Run druck kit install to prepare them.`
  - `The project uses '<name>' from your own kits, but it is not installed. Install it with druck kit add -g <source>, or through the skill that provides it.`
  - `'<name>' <version> is already installed.` / `Replaced '<name>' 1.3.0 with 1.2.0.` / `Updated '<name>' 1.2.0 → 1.3.0.` / `All kits are up to date.`
  - `Component '<x>' loads LaTeX package '<p>', which the kit does not list in druckform.latex.`
  - `publish with druck kit pack, or add it to bundleDependencies`
- Texts this plan fixes (the spec describes them without wording):
  - no base image: `The druckform Docker image is not on this machine yet, so the LaTeX packages were not prepared. Run druck kit install after your first Docker render.`
  - a package that fails to load: `Kit '<kit>': LaTeX package '<p>' could not be loaded and is left out of the prepared image.` (`<kit>` = every kit listing it, comma-separated)
  - after a build: `Prepared LaTeX packages for Docker renders (<image>).`
- No client context in any file, commit or message.

## Review Focus

1. **`kit prune` meets a recorded lockfile it cannot read** (corrupt YAML, permission denied): prune must stop without removing anything and name the file — never treat an unreadable lockfile as "refers to nothing". Test in Task 10.
2. **A project `user` reference whose user-wide entry exists but is not installed** (lockfile missing or cache gone): the spec's "not installed" message, not 3b's "listed in <file> but not installed. Run druck kit install." pointing at the project. Test in Task 1.
3. **Docker binary present but daemon down** (`docker info` exits non-zero): `add`/`install` print the Docker-not-available line and exit 0; a render still relays as today. Test in Task 4.
4. **`outdated` with one unreachable source** (bad git URL, npm 404): that kit shows `unreachable: <reason>`, the other kits still print, exit 0. Test in Task 6.
5. **Duplicate or already-warmed packages across kits** (two kits list `tikz`; one lists `fontspec`, which the druckform image warms): the package set has each once and excludes warmed ones, so the image name does not change when a warmed package is added. Test in Task 3.

---

### Task 1: Projects reference user-wide kits (`user` source)

**Files:**
- Modify: `src/commands/kit-list.ts`, `src/commands/doctor.ts` (note instead of failure for a missing user-wide kit), `src/kit/install/sources.ts`, `src/kit/install/lockfile.ts`, `src/kit/install/installed.ts`, `src/kit/install/kit-list-file.ts`, `src/kit/install/commands.ts`, `src/kit/loader.ts` (the `install.source` type accepts `"user"`), `src/cli.ts` (add positional description mentions `user:<name>`)
- Test: `tests/unit/kit-sources.test.ts`, `tests/unit/kit-lockfile.test.ts`, `tests/integration/kit-installed.test.ts`, `tests/integration/kit-commands.test.ts`

**Interfaces:**
- Produces: `KitSource` gains `{ kind: "user" }`. `parseKitSource("user", dir)` → `{ kind: "user" }`. `parseAddSpec("user:@acme/x-kit", dir)` → `{ name: "@acme/x-kit", source: { kind: "user" } }`. `LockedKit` for a user ref: `{ name, resolved: "user", permissions: NO_PERMISSIONS }` (written as `resolved: user` only). `KitEntry.install.source` may be `"user"`; its `origin` is the user-wide kit's origin. `installedKitsOf` resolves user refs.

- [ ] **Step 1: Write failing tests**
  - `kit-sources`: `parseKitDeclarations({ "@acme/x-kit": "user", "@acme/y-kit": { source: "user", alias: "y" } }, "/p/druckform.yaml")` returns sources `{ kind: "user" }` with alias `y`; `parseAddSpec("user:@acme/x-kit", "/p")` as above; `parseAddSpec("user:", "/p")` throws.
  - `kit-list-file`/`readUserKits`: a `kits.yaml` with `"@acme/x-kit": user` throws `…kits.yaml: kit '@acme/x-kit': 'user' is only allowed in a project's druckform.yaml.`
  - `kit-lockfile`: round-trip of a user entry writes exactly `resolved: user` under the name and reads back `{ resolved: "user", permissions: NO_PERMISSIONS }`.
  - `kit-installed`: user-wide list has `@acme/box-kit` from a `.tgz` (installed with `kitAdd(..., { global: true })`); a project lists `"@acme/box-kit": user`; `installedKits(project)` returns the kit with `install.source === "user"`, `install.origin === "file:<real tgz path>"`, `dir` = the user-wide cache folder, alias from the project. When the user-wide list lacks it, or lists it but its `kits.lock` is deleted: throws exactly the spec's not-installed text with `<source>` = the user-wide spec when known, else `<name>`.
  - `kit-commands`: in a project, `kitAdd("user:@acme/box-kit", { global: false, cwd: proj })` writes `"@acme/box-kit": user` to `druckform.yaml` and a `resolved: user` lock entry, returns 0, fetches nothing; when the user-wide list lacks the kit it returns 1 with the not-installed text; with `global: true` it returns 1 with `'user:' adds a reference to a project; it cannot be used with -g.`; `kitInstall` in that project prints `  @acme/box-kit: from your own kits` and fetches nothing.
  - `kit-list` / `doctor` (in `tests/integration/kit-list.test.ts`, `tests/integration/doctor.test.ts`): a project referencing a user-wide kit that is not installed → `druck kit list` and `druck doctor` exit normally and show the not-installed text as a note for that kit, instead of failing.

- [ ] **Step 2: Run them, verify they fail** — `env -u DRUCKFORM_TEMPLATES_DIR pnpm vitest run tests/unit/kit-sources.test.ts tests/unit/kit-lockfile.test.ts tests/integration/kit-installed.test.ts tests/integration/kit-commands.test.ts` → FAIL on the new cases.

- [ ] **Step 3: Implement**
  - `parseKitSource`: exact text `user` → `{ kind: "user" }`; `parseAddSpec`: prefix `user:` → name after it (validated as a package name).
  - `readUserKits` rejects `user` with the message above.
  - `lockMatches` for `user`: `locked.resolved === "user"`. `readLockfile`/`writeLockfile` accept the bare entry.
  - `installedKitsOf`: for a `user` decl, read `readUserKits()` and its lockfile once per call, find the entry by name, and load it with the existing `loadInstalled` against the user-wide list/lock; keep the project decl's alias; set `install.source = "user"`; map "not listed" and "not installed" to the spec text.
  - `kitAdd` with a `user` source: skip `acquire`; check the user-wide entry loads (same message on failure); write list + lock; run `approvalStep`. `kitInstall`: user entries are copied to the lock with the line above.
  - `kitRemove` needs no change (verify by the existing test path).

- [ ] **Step 4: Run tests, verify they pass**; also the whole `tests/integration/kit-*.test.ts` set.

- [ ] **Step 5: Commit** — `git add` the files above; `git commit -m "feat: let projects reference user-wide kits by name"`

---

### Task 2: `druckform.latex` and the warmed-package list

**Files:**
- Modify: `src/kit/loader.ts` (read `latex` from `package.json`'s `druckform` section; `KitEntry.latex: string[]`), `src/kit/install/check.ts` (nothing extra if the loader validates)
- Create: `src/latex/prewarmed.ts`
- Test: `tests/unit/kit-loader.test.ts`, `tests/integration/prewarm-sync.test.ts`

**Interfaces:**
- Produces: `KitEntry.latex: string[]` (empty when absent). `export const LATEX_PACKAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9-]*$/` and `export const PREWARMED_PACKAGES: readonly string[]` in `src/latex/prewarmed.ts`.

- [ ] **Step 1: Write failing tests**
  - `kit-loader`: `"druckform": { "latex": ["tikz", "pgfplots"] }` → `kit.latex` equals `["tikz", "pgfplots"]`; missing → `[]`; `["tikz", "foo}\\input{x"]` throws `Kit '<name>', package.json: 'druckform.latex' entry 'foo}\input{x' is not a LaTeX package name (letters, digits and '-').`; `"latex": "tikz"` throws `Kit '<name>', package.json: 'druckform.latex' must be a list of LaTeX package names.`
  - `prewarm-sync`: new case — `new Set(PREWARMED_PACKAGES)` equals the package names extracted from `docker/tectonic-prewarm.tex` with the test's existing `extractPackageNames`.

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement** the loader reading and `prewarmed.ts` (a literal list matching the `.tex` today).
- [ ] **Step 4: Run, verify pass**, plus `tests/integration/kit-check.test.ts` (add-time checks inherit the loader error).
- [ ] **Step 5: Commit** — `feat: kits list their LaTeX packages in druckform.latex`

---

### Task 3: LaTeX image module (pure parts + build with an injected runner)

**Files:**
- Create: `src/kit/latex-image.ts`
- Test: `tests/unit/latex-image.test.ts`

**Interfaces:**
- Consumes: `KitEntry.latex`, `PREWARMED_PACKAGES`, `defaultImage()`.
- Produces:
  ```ts
  export interface ProcResult { status: number | null; stdout: string; stderr: string; error?: Error }
  export type ProcRunner = (cmd: string, args: string[], opts?: { cwd?: string }) => ProcResult;
  export const realRunner: ProcRunner; // spawnSync with encoding "utf8"
  export function packageSet(kits: KitEntry[]): string[];          // sorted, unique, minus PREWARMED_PACKAGES
  export function baseImage(env: NodeJS.ProcessEnv): string;
  export function latexImageName(baseId: string, packages: string[]): string;
  export function warmTex(packages: string[]): string;
  export type PrepareOutcome =
    | { kind: "none" }                         // empty set
    | { kind: "exists"; image: string }
    | { kind: "built"; image: string; failed: string[] }
    | { kind: "no-docker" }
    | { kind: "no-base"; base: string }
    | { kind: "failed"; failed: string[] };    // no package loaded; nothing built
  export function prepareLatexImage(kits: KitEntry[], opts: { env: NodeJS.ProcessEnv; run?: ProcRunner }): PrepareOutcome;
  export function findLatexImage(kits: KitEntry[], opts: { env: NodeJS.ProcessEnv; run?: ProcRunner }): { packages: string[]; image?: string };
  export function warmLocalTectonic(kits: KitEntry[], opts: { env: NodeJS.ProcessEnv; run?: ProcRunner }): string[]; // returns warning lines
  ```

- [ ] **Step 1: Write failing tests** (fake `ProcRunner` that records calls and answers by command):
  - `packageSet` of kits `["tikz","pgfplots"]`, `["tikz","fontspec"]` → `["pgfplots","tikz"]` (fontspec is warmed).
  - `latexImageName("sha256:abc", ["pgfplots","tikz"])` equals `druckform-latex:` + first 16 hex of `sha256("sha256:abc\npgfplots\ntikz")`; order of input does not matter after `packageSet`.
  - `warmTex(["tikz"])` equals `"\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}\n\\end{document}\n"`.
  - `prepareLatexImage`: empty set → `none` with no runner calls; `docker info` fails or ENOENT → `no-docker`; `docker image inspect --format {{.Id}} <base>` fails → `no-base` (no `docker pull` ever called); derived image inspect succeeds → `exists`; else a `docker build` call with `-t <name>`, both `--label`s, `--platform` only when `DRUCK_DOCKER_PLATFORM` is set, context = a temp folder holding exactly `Dockerfile` and `warm.tex`; the Dockerfile text is `FROM <base>\nCOPY warm.tex /tmp/warm.tex\nRUN cd /tmp && tectonic --untrusted warm.tex && rm -f warm.tex warm.pdf\n` → `built` with `failed: []`; the temp folder is removed afterwards.
  - Fallback: first build fails; runner then answers per-package builds (one `docker build` per package with a one-package `warm.tex`, tagged with a throwaway tag) where `badpkg` fails; result is a final build from the packages that loaded, `built` with `failed: ["badpkg"]`. Throwaway tags are removed with `docker image rm`.
  - `findLatexImage`: returns `{ packages, image }` when inspect of the derived name succeeds, `{ packages }` otherwise; `{ packages: [] }` with no calls for an empty set.
  - `warmLocalTectonic`: `tectonic` not found (ENOENT) → `[]` and no further calls; found → one run `tectonic --untrusted warm.tex` in a temp folder, without overriding `TECTONIC_CACHE_DIR`; a non-zero exit → one warning `Could not warm the local LaTeX cache: <first stderr line>`.

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement.** Fallback: build each package alone with a temp tag `druckform-latex-probe:<random hex>`, collect failures, `docker image rm` every probe tag, then one build of the full image from the packages that loaded. With none loaded, build nothing and return `failed`.
- [ ] **Step 4: Run, verify pass.**
- [ ] **Step 5: Commit** — `feat: build a Docker image with the LaTeX packages kits list`

---

### Task 4: Wire LaTeX preparation, the no-op `add` and the lockfile record into add/install

**Files:**
- Create: `src/kit/install/known-lockfiles.ts`
- Modify: `src/kit/install/commands.ts`
- Test: `tests/integration/kit-commands.test.ts`, `tests/unit/known-lockfiles.test.ts`

**Interfaces:**
- Consumes: Task 3's `prepareLatexImage`, `warmLocalTectonic`, `ProcRunner`; Task 1's `user` handling.
- Produces: `export function recordLockfile(lockFile: string): void` and `export function knownLockfiles(): { existing: string[]; dropped: string[] }` (reads `<home>/lockfiles.yaml`, a YAML list of absolute paths; always includes `<home>/kits.lock` when it exists; `dropped` = recorded paths that no longer exist, removed from the file). `KitAddOptions` and `kitInstall` opts gain `run?: ProcRunner` (TEST ONLY doc comment like `npmSpecOverride`). Exported `prepareAfterChange(kits: KitEntry[], env, run?)`: prints the outcome lines, never throws.

- [ ] **Step 1: Write failing tests**
  - `known-lockfiles`: record twice → listed once; a recorded path deleted → in `dropped` and gone from the file; `kits.lock` counted without being recorded.
  - `kit-commands`:
    - adding the same `.tgz` twice: second call prints `'@acme/box-kit' 1.0.0 is already installed.`, leaves `druckform.yaml` and `druckform.lock` byte-identical (compare contents and mtime), returns 0.
    - adding a `.tgz` at the same path with version 1.1.0 after 1.0.0 prints `Updated '@acme/box-kit' 1.0.0 → 1.1.0.`; then 1.0.0 again prints `Replaced '@acme/box-kit' 1.1.0 with 1.0.0.`.
    - with a kit listing `latex: ["tikz"]` and a fake runner: `add` calls `docker build` once; the no-op second `add` calls `docker image inspect` for the derived name and builds again only if the fake says it is missing; fake `docker info` failing → output contains the exact Docker-not-available line with the kit name, exit 0.
    - `kitAdd` and `kitInstall` record the lockfile they wrote (`knownLockfiles().existing` contains it).

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement.** No-op condition for `tgz` (and for every source after acquire): the list already declares the name with an equal `spec`, `lockMatches`, the lock's `integrity` equals the acquired entry's integrity, and `quickCheckCached` passes for the cache folder → skip `store`/writes. For `tgz`, compute `integrityOf(path)` before `acquire` and short-circuit without unpacking. After any `add`/`install` (no-op included): `prepareAfterChange(installedKits(<project or undefined>).kits, process.env, run)` — inside a project with `-g`, prepare the user-wide set and also the project's set when the project references the kit (`user` source). Then `approvalStep` as today.
- [ ] **Step 4: Run, verify pass**; whole `tests/integration/kit-*.test.ts`.
- [ ] **Step 5: Commit** — `feat: prepare LaTeX packages on kit add/install and skip re-adding an installed kit`

---

### Task 5: Docker renders use the derived image; doctor note

**Files:**
- Modify: `src/engine/run.ts`, `src/commands/doctor.ts`
- Test: `tests/unit/docker-relay.test.ts` (or the existing run-engine test that injects `d.spawn`), `tests/integration/doctor.test.ts`

**Interfaces:**
- Consumes: `findLatexImage`, `baseImage`, `ProcRunner`.

- [ ] **Step 1: Write failing tests**
  - Relay with kits whose set is non-empty and a runner answering the derived inspect: the `docker run` args contain `druckform-latex:<hex>` instead of the base image; no other arg changes.
  - Same with the image missing: base image used, stderr contains the exact "not prepared for Docker" note once.
  - Empty set: no `docker image inspect` call at all, base image used, no note.
  - `doctor` in a project whose kits list `tikz`, Docker available (fake), derived image missing → a note containing `druck kit install`; image present or Docker unavailable → no note.

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement.** In `run.ts`, replace `env.DRUCK_DOCKER_IMAGE ?? defaultImage()` with `baseImage(env)` and then `findLatexImage(kits, { env, run })`, where `run` wraps the injected `d.spawn` (add a `run?: ProcRunner` to the deps if `d.spawn` cannot serve). Doctor gets the runner through its existing deps object or a new optional one.
- [ ] **Step 4: Run, verify pass**; plus `tests/integration/render-containment.test.ts`.
- [ ] **Step 5: Commit** — `feat: Docker renders use the prepared LaTeX image when it exists`

---

### Task 6: `druck kit outdated`

**Files:**
- Create: `src/kit/install/update.ts`
- Modify: `src/cli.ts`, `src/kit/install/fetch.ts` (export helpers for `npm view … versions dist-tags --json` and `git ls-remote --tags/--heads` if not already reusable)
- Test: `tests/integration/kit-outdated.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type OutdatedRow =
    | { name: string; source: "npm"; locked: string; wanted?: string; latest?: string }
    | { name: string; source: "git-tag"; locked: string; newer: string[] }
    | { name: string; source: "git-branch"; locked: string; head: string; moved: boolean }
    | { name: string; source: "pinned" | "user-wide" }
    | { name: string; source: "unreachable"; reason: string };
  export async function outdatedRows(opts: { global: boolean; cwd: string; npmSpecOverride?: Record<string, string>; tmpRoot?: string }): Promise<OutdatedRow[]>;
  export async function kitOutdated(opts: { global: boolean; cwd: string; json: boolean }): Promise<number>;
  ```
  CLI: `druck kit outdated [-g] [--json]`.

- [ ] **Step 1: Write failing tests** (no network: git from a local `file://` bare repo with tags `v1.0.0`, `v1.1.0`, `v2.0.0` and a branch `main`; npm through a stubbed version list — add a TEST ONLY hook mirroring `npmSpecOverride` that supplies the `npm view` JSON):
  - git tag locked at `v1.0.0` → `newer: ["v1.1.0", "v2.0.0"]`; branch locked at an old commit after a new commit is pushed → `moved: true` with short shas (7 hex).
  - npm with range `^1.0.0`, locked `1.0.0`, versions `1.0.0, 1.2.0, 2.0.0`, latest `2.0.0` → `wanted: "1.2.0"`, `latest: "2.0.0"`.
  - `file:` and raw-commit kits → `pinned`; a project `user` ref → `user-wide`.
  - A git kit whose URL no longer exists → `unreachable` with git's first error line, and the other rows still present; `kitOutdated` returns 0.
  - `--json` prints one JSON array of the rows.

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement**, plain-text table with columns `Kit`, `Locked`, `Wanted`, `Latest/Newer` (format is the builder's).
- [ ] **Step 4: Run, verify pass.**
- [ ] **Step 5: Commit** — `feat: druck kit outdated`

---

### Task 7: `druck kit update`

**Files:**
- Modify: `src/kit/install/update.ts`, `src/kit/install/commands.ts` (export `acquire`, `store`, `targetOf`, `approvalStep`, `prepareAfterChange` for reuse, or move them to a shared internal module), `src/cli.ts`
- Test: `tests/integration/kit-update.test.ts`

**Interfaces:**
- Produces: `export async function kitUpdate(opts: { name?: string; global: boolean; cwd: string; asker?: Asker; run?: ProcRunner; npmSpecOverride?: Record<string, string> }): Promise<number>`. CLI: `druck kit update [name] [-g]`.

- [ ] **Step 1: Write failing tests**
  - npm `^1.0.0` locked 1.0.0 with 1.2.0 available → lock version 1.2.0, output `Updated '<name>' 1.0.0 → 1.2.0.`; 2.0.0 never taken.
  - git branch moved → new commit in the lock; git tag → unchanged, output contains `druck kit add git+<url>#<new ref>`.
  - Nothing to move → `All kits are up to date.`, lockfile unchanged.
  - Two kits, the second fails to fetch → exit 1, message names the second kit, lockfile byte-identical to before.
  - Updated version declaring more permissions, non-interactive asker → output has the `Run druck approve to allow it.` line; a render-time approval check (`kitsNeedingApproval`) reports it.
  - `update <name>` for a name not in the list → exit 1 `Kit '<name>' is not listed in <file>.`

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement**: resolve targets per row from Task 6, acquire all, store all, write the lockfile once, `recordLockfile`, `prepareAfterChange`, `approvalStep`.
- [ ] **Step 4: Run, verify pass.**
- [ ] **Step 5: Commit** — `feat: druck kit update`

---

### Task 8: `druck kit new`

**Files:**
- Create: `src/kit/author/new.ts`
- Modify: `src/cli.ts`, `src/commands/scaffold.ts` (only if its template/component text needs to be callable with an explicit target folder: extract `templateYamlText` / `tsComponentText` helpers)
- Test: `tests/integration/kit-new.test.ts`

**Interfaces:**
- Produces: `export function kitNew(opts: { name: string; dir?: string; skill: boolean; cwd: string }): { created: string[] }`. CLI: `druck kit new <name> [--dir] [--skill] [--json]`.

- [ ] **Step 1: Write failing tests**
  - `kitNew({ name: "@acme/druckform-kit", skill: false, cwd: tmp })` creates `druckform-kit/` with `package.json` (`name`, `version: "0.1.0"`, `files: ["templates", "components", "kit.yaml"]`, `druckform: { versions: ["<major.minor of the running druckform>"], permissions: [], latex: [] }`), `kit.yaml`, `templates/<short>/template.yaml`, `components/<short>-box.ts`, `example.md` (frontmatter `use: "@acme/druckform-kit"` and `template: "@acme/druckform-kit/<short>"`, and a `:::<short>-box` block), `README.md`. `<short>` = name without scope and without `-kit` (`druckform`).
  - The created folder passes `checkKit(dir, "@acme/druckform-kit")` (3b) without errors.
  - `skill: true` → kit under `<dir>/kit/`, plus `<dir>/skill/SKILL.md` containing `druck kit add -g file:`, `kit.tgz`, `druck kit add user:@acme/druckform-kit`.
  - Invalid name `Bad Name` → throws 3b's name error; existing non-empty folder → throws `<dir> already exists and is not empty.`
  - CLI `--json` prints `{ "created": [...] }`.

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement.** SKILL.md wording is the builder's within the three required commands; it has frontmatter `name: <short>-kit` and `description`.
- [ ] **Step 4: Run, verify pass.**
- [ ] **Step 5: Commit** — `feat: druck kit new`

---

### Task 9: `druck kit check` (author)

**Files:**
- Create: `src/kit/author/check.ts`
- Modify: `src/cli.ts`
- Test: `tests/integration/kit-author-check.test.ts`

**Interfaces:**
- Consumes: 3b `checkKit`, `PREWARMED_PACKAGES`, `LATEX_PACKAGE_NAME`, `storeKitApproval`, `kitApprovalKey`.
- Produces: `export async function kitCheck(opts: { dir: string; render?: (ctx: { project: string; home: string; doc: string; out: string }) => Promise<{ code: number; output: string }> }): Promise<{ errors: string[]; warnings: string[]; rendered: "ok" | "failed" | "skipped" }>` and `kitCheckCommand(dir, json)` returning the exit code. CLI: `druck kit check [folder] [--json]`.

- [ ] **Step 1: Write failing tests**
  - Kit made with Task 8's `kitNew` → `errors: []`, exit 0.
  - Kit whose component imports a library not in the kit → one error with 3b's missing-library text, exit 1.
  - Component preamble `\usepackage{tikz}` with `latex: []` → warning exactly `Component '<x>' loads LaTeX package 'tikz', which the kit does not list in druckform.latex.`; with `latex: ["tikz"]` → none; preamble `\usepackage{xcolor}` (warmed) → none.
  - Production dependency not in `bundleDependencies` → warning containing `publish with druck kit pack, or add it to bundleDependencies`.
  - Example render: with an injected `render` fake, it receives a temp `project` whose `druckform.yaml` lists the kit as `file:<kit dir>`, a temp `home` whose `approvals.yaml` approves the kit's declared permissions under `kitApprovalKey(name, "file:<real kit dir>")`, and both temp folders are gone after `kitCheck` returns. A fake returning a non-zero code with a denial message → that message is an error.
  - No `example.md` → `rendered: "skipped"` and no render call.
  - `--json` prints `{ "errors": [...], "warnings": [...] }`.

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement.** Preamble collection: resolve each kit template (and `base` with `use: [{ kit }]`) as `tests/integration/prewarm-sync.test.ts` does and read `entry.def.preamble` per component, keeping the component name. The default `render` spawns `process.execPath` with druckform's own CLI file (`dist/cli.js` resolved from the running module) `render <doc> --out <out>` in `project`, with `DRUCKFORM_HOME=<home>`; it uses the normal engine choice. With neither render tools nor Docker, the CLI's error is reported as `rendered: "skipped"` with a warning line `The example was not rendered: <reason>`.
- [ ] **Step 4: Run, verify pass.**
- [ ] **Step 5: Commit** — `feat: druck kit check for kit authors`

---

### Task 10: `druck kit pack` and `druck kit prune`

**Files:**
- Create: `src/kit/author/pack.ts`, `src/kit/prune.ts`
- Modify: `src/cli.ts`
- Test: `tests/integration/kit-pack.test.ts`, `tests/integration/kit-prune.test.ts`

**Interfaces:**
- Consumes: Task 9 `kitCheck` (without render: pass a `render` that returns skipped, or an option `noRender: true`), 3b `unpack`/`checkKit`, Task 4 `knownLockfiles`, Task 3 `packageSet`/`latexImageName`/`baseImage`/`ProcRunner`.
- Produces: `export async function kitPack(opts: { dir: string; out?: string; skill?: string }): Promise<{ file: string; size: number; files: number }>`; `export function kitPrune(opts: { dryRun: boolean; run?: ProcRunner }): { removedDirs: string[]; removedImages: string[] }`. CLI: `druck kit pack [folder] [--out <file>] [--skill <dir>]`, `druck kit prune [--dry-run]`.

- [ ] **Step 1: Write failing tests**
  - pack: kit with dependency `left-pad-local` (a local folder dependency installed into `node_modules` by the test, no network) → `.tgz` at `<dir>/<short>-<version>.tgz` whose entries all start with `package/`, include `package/node_modules/left-pad-local/index.js`, exclude a devDependency's folder, and whose `package/package.json` has `bundleDependencies: ["left-pad-local"]`; `kitAdd("file:<tgz>")` in a temp project accepts it.
  - pack with a dependency missing from `node_modules` → throws `Dependency 'x' is not installed in <dir>. Run your package manager's install first.`, no file left.
  - `--skill <dir>` writes `<dir>/kit.tgz`; `out` and `skill` together throw.
  - prune: two cache folders, one referenced by a recorded project lockfile, one not → only the second removed; `dryRun` removes nothing and lists it; a recorded lockfile that fails to parse → throws naming the file, nothing removed; derived images (fake runner `docker image ls --filter label=org.druckform.base --format …`) whose name matches no package set of a known lockfile, or whose base label differs from the current base, are removed with `docker image rm`; Docker unavailable → only folders pruned.

- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Implement.** Pack builds a staged copy in a temp folder (files npm would publish: `files` list + `package.json` + README/LICENSE), copies each production dependency's resolved real folder (following pnpm symlinks, walking transitive `dependencies`) to `node_modules/<name>`, writes the `bundleDependencies` field into the staged `package.json`, tars it with node-tar under `package/` (`portable: true`, sorted entries), then re-validates with 3b's unpack and `checkKit` in another temp folder; on failure removes the output file.
- [ ] **Step 4: Run, verify pass.**
- [ ] **Step 5: Commit** — `feat: druck kit pack and druck kit prune`

---

### Task 11: Docs, changeset, Docker e2e check

**Files:**
- Modify: `README.md`, `docs/extending-druckform.md`, `docs/authoring.md`, `tests/e2e/in-container.sh` (+ a fixture kit with `druckform.latex`)
- Create: `.changeset/kit-maintenance.md` (minor, `@druckform/core`)

- [ ] **Step 1:** Document: `outdated`/`update` rules, `user` references, `druckform.latex` and the prepared image, the author workflow (`new` → `check` → `pack`, publish the packed file), the skill flow, `prune`. No client context.
- [ ] **Step 2:** e2e: a fixture kit listing one package not in `PREWARMED_PACKAGES` (pick a small one, e.g. `lipsum`); in-container check that `druck kit add` prints a build line or the Docker-not-available line as appropriate for the harness (the harness has no Docker daemon inside: assert the exact Docker-not-available line and exit 0).
- [ ] **Step 3:** `pnpm biome check .`, `pnpm -w build`, full `env -u DRUCKFORM_TEMPLATES_DIR pnpm vitest run` → green.
- [ ] **Step 4: Commit** — `docs: kit updates, author tools and LaTeX packages`
