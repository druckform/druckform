# Kits step 3b: installing kits — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `druck kit add/remove/install/list` install kits from npm, git, `.tgz` files and folders into a shared cache, pinned by a lockfile, with per-user approval of each kit's permissions tied to its name and origin.

**Architecture:** New modules under `packages/druckform/src/kit/install/` handle sources, lockfile, fetching, unpacking, cache and checks. The catalog loads installed kits from the lockfile next to the bundled ones; 3a's sandbox runs their code as `kit` owners and now refuses unapproved installed kits. Approvals extend 3a's `approvals.yaml` with a `kits:` map. The Docker relay mounts used kits read-only and points the container at the host's druckform folder.

**Tech Stack:** TypeScript 6, Node ≥ 22.13 (kit code needs 26), vitest 5, esbuild (3a's `bundleRestricted`), js-yaml, `tar` (node-tar, new dependency), the `npm` and `git` CLIs.

**Spec:** `docs/superpowers/specs/2026-12-18-kit-install-design.md` (builds on `2026-12-18-kit-restricted-process-design.md`)

## Global Constraints

- The lockfile never holds approvals; no approval is ever read from a project file.
- No install script runs, and no kit code is evaluated, at `add` or `install` (checks only read files and bundle).
- An approval is tied to `<name> <origin>`; origin = npm registry URL, git repository URL without ref, real path of a `.tgz`, real path of a folder.
- A new version from the same origin asks again only when permissions grow (3a's `covers`).
- Cache path: `<druckform home>/kits/<name>/<version>-<first 12 hex of the checksum>/`, read-only after unpacking; nothing writes there afterwards.
- Unpack rejects: hard links, device/fifo entries, absolute paths, paths leading outside the target, entries outside `package/` in npm tarballs, symlinks whose target lies outside the kit. Symlinks inside the kit are kept; `node_modules/.bin` is skipped.
- A document never triggers a download: a listed kit that is not installed is an error naming `druck kit install`.
- Installed kits never live below druckform's own `kits/` folder (they would be trusted).
- Missing-library message, verbatim: `Kit '<name>': <component file> imports '<package>', which is not in the kit. Add it to "dependencies" and "bundleDependencies" in the kit's package.json, then pack or publish the kit again.`
- Local warning, verbatim, one finding per render naming every such kit: `The kit '<name>' is installed from outside druckform. Its LaTeX is not contained when rendering locally; render with --engine docker to contain it.` (several kits: `The kits '<a>', '<b>' are installed …`).
- Version table: below 1.0 → error when the major.minor is not listed; from 1.0 → warning when only the minor is missing, error when the major is missing.
- Tests never touch the real registry or the user's `~/.druckform`; they set `DRUCKFORM_HOME` to a temp folder, unset `DRUCKFORM_TEMPLATES_DIR`, and delete env vars with `Reflect.deleteProperty`.
- Before every commit: `pnpm biome check .` and `pnpm -w build` from the repo root. Stage files by explicit path; never commit `docs/comments.md`.

## Review Focus

1. **A project's `druckform.yaml` with comments and other keys** — `kit add`/`remove` must keep them byte-for-byte; only the `kits:` block changes. Test in Task 8.
2. **Two projects sharing one cached kit, one removing it** — the cache folder stays and the other project still renders. Test in Task 8.
3. **A `.tgz` whose `package.json` name differs from the `kits:` key** (a renamed or swapped file) — `add`/`install` fail naming both names. Test in Task 5.
4. **A cache folder changed after install** (a file edited or deleted) — it is not used; render errors naming `druck kit install`, and `install` re-fetches it. Test in Task 3 and Task 6.
5. **Approval prompt for an update that drops a permission** — no prompt (covered); one that adds `network` prompts and names only what is new plus the full list. Test in Task 7.

---

## File structure

| File | Responsibility |
|---|---|
| `src/home.ts` (new) | `druckformHome()`: `DRUCKFORM_HOME` or `~/.druckform` |
| `src/kit/install/sources.ts` (new) | `KitSource` type, parsing `kits:` entries and `<spec>` arguments |
| `src/kit/install/kit-list-file.ts` (new) | Read and text-edit the `kits:` block of `druckform.yaml` / `kits.yaml` |
| `src/kit/install/lockfile.ts` (new) | Read/write `druckform.lock` / `kits.lock` |
| `src/kit/install/unpack.ts` (new) | Safe `.tgz` unpacking |
| `src/kit/install/cache.ts` (new) | Cache paths, store, verify (digest file) |
| `src/kit/install/fetch.ts` (new) | npm / git / tgz / folder fetching to a `.tgz` or folder |
| `src/kit/install/check.ts` (new) | Kit checks at add: name, versions, libraries, symlinks |
| `src/kit/versions.ts` (new) | Version table |
| `src/kit/install/installed.ts` (new) | Which kits a project or user uses, from lockfile + cache |
| `src/kit/install/commands.ts` (new) | `kit add/remove/install` |
| `src/project/project.ts` | `kits:` key |
| `src/kit/loader.ts` | `KitEntry.install`, `KitEntry.versions` |
| `src/template/catalog.ts` | Load installed kits |
| `src/sandbox/approvals.ts`, `sandbox.ts` | Kit approvals |
| `src/commands/approve.ts`, `render.ts`, `preview-component.ts`, `kit-list.ts` | Approval, warning, list |
| `src/engine/run.ts`, `docker-relay.ts` | Mounts and `DRUCKFORM_HOME` |
| `src/cli.ts` | New subcommands |
| `kits/consulting/package.json` | `druckform.versions` |
| `docs/extending-druckform.md`, `README.md`, `.changeset/kit-install.md`, `tests/e2e/in-container.sh` | Docs, changeset, e2e |

All paths below are relative to `packages/druckform/` unless they start with `docs/`, `tests/e2e/` or `.changeset/`.

---

### Task 1: Druckform home, kit sources and the `kits:` key

**Files:**
- Create: `src/home.ts`, `src/kit/install/sources.ts`, `src/kit/install/kit-list-file.ts`
- Modify: `src/project/project.ts`, `src/sandbox/approvals.ts` (`approvalsFile` uses `druckformHome`)
- Test: `tests/unit/kit-sources.test.ts`, `tests/unit/kit-list-file.test.ts`, `tests/unit/project.test.ts` (extend)

**Interfaces:**
- Produces:
  - `druckformHome(): string` — `process.env.DRUCKFORM_HOME` if set (resolved), else `path.join(os.homedir(), ".druckform")`.
  - `type KitSource = { kind: "npm"; range: string } | { kind: "git"; url: string; ref: string } | { kind: "tgz"; path: string } | { kind: "folder"; path: string }` (paths absolute).
  - `interface KitDeclaration { name: string; source: KitSource; spec: string; alias?: string }` (`spec` = the text as written).
  - `parseKitSource(spec: string, baseDir: string): KitSource`
  - `parseKitDeclarations(raw: unknown, file: string): KitDeclaration[]` — throws `Error` naming `file`.
  - `parseAddSpec(arg: string, baseDir: string): { name?: string; source: KitSource }` — bare `@a/b` or `b` → npm, name known, range filled later; `name@range` → npm; `git+…#ref`, `file:…`, a path ending `.tgz`, or an existing folder path → name read later from the kit.
  - `Project.kits: KitDeclaration[]` (empty when absent).
  - `readUserKits(): { file: string; kits: KitDeclaration[] }` — `<home>/kits.yaml`, empty when absent.
  - `writeKitsBlock(file: string, kits: KitDeclaration[]): void` — replaces or appends the top-level `kits:` block, keeping every other byte.

- [ ] **Step 1: Write the failing tests**

```ts
// kit-sources.test.ts
test("npm range", () => expect(parseKitSource("^1.2.0", "/p")).toEqual({ kind: "npm", range: "^1.2.0" }));
test("git with tag", () => expect(parseKitSource("git+https://h/r.git#v2.0.1", "/p"))
  .toEqual({ kind: "git", url: "https://h/r.git", ref: "v2.0.1" }));
test("git without ref is an error", () => expect(() => parseKitSource("git+https://h/r.git", "/p")).toThrow(/tag or commit/));
test("file .tgz relative to the yaml", () => expect(parseKitSource("file:./v/k-1.0.0.tgz", "/p"))
  .toEqual({ kind: "tgz", path: "/p/v/k-1.0.0.tgz" }));
test("file folder", () => expect(parseKitSource("file:../draft", "/p/q")).toEqual({ kind: "folder", path: "/p/draft" }));
test("object form with alias", () => expect(parseKitDeclarations({ "@a/brand-kit": { source: "^3.0.0", alias: "brand" } }, "f"))
  .toEqual([{ name: "@a/brand-kit", source: { kind: "npm", range: "^3.0.0" }, spec: "^3.0.0", alias: "brand" }]));
test("duplicate alias is an error", () => expect(() => parseKitDeclarations(
  { "@a/x-kit": { source: "^1.0.0", alias: "x" }, "@b/y-kit": { source: "^1.0.0", alias: "x" } }, "f")).toThrow(/alias 'x'/));
test("invalid range is an error", () => expect(() => parseKitSource("not a range!", "/p")).toThrow(/version range/));
test("druckformHome honours DRUCKFORM_HOME", () => { process.env.DRUCKFORM_HOME = "/tmp/h"; expect(druckformHome()).toBe("/tmp/h"); Reflect.deleteProperty(process.env, "DRUCKFORM_HOME"); });

// kit-list-file.test.ts
test("appends a kits block and keeps comments", () => {
  // file: "# team settings\ntemplate: report   # default\n"
  // after writeKitsBlock(file, [npm ^1.2.0 '@a/b-kit']):
  // "# team settings\ntemplate: report   # default\nkits:\n  \"@a/b-kit\": \"^1.2.0\"\n"
});
test("replaces only the kits block", () => {
  // "kits:\n  old: ^1.0.0\n# keep\nstyle: s.yaml\n" → "kits:\n  \"@a/b-kit\": \"^1.2.0\"\n# keep\nstyle: s.yaml\n"
});
test("removes the block when the list is empty", () => { /* "kits:\n  a: ^1\nstyle: s\n" → "style: s\n" */ });
test("a flow-style kits map is refused", () => { /* "kits: { a: ^1 }\n" → throws /edit .* by hand/ */ });
```

Project test: `loadProject` of a yaml with `kits: { "@a/b-kit": "^1.0.0" }` gives `project.kits[0].name === "@a/b-kit"`; `kits: 3` → `ProjectError` naming `'kits'`.

- [ ] **Step 2: Run, expect FAIL** — `pnpm vitest run tests/unit/kit-sources.test.ts tests/unit/kit-list-file.test.ts tests/unit/project.test.ts` → missing modules.
- [ ] **Step 3: Implement.** Ranges are checked with a small semver-range validator (exact `1.2.3`, `^`, `~`, `>=`, `x`-ranges, `||`); keep it in `sources.ts` with `satisfies(version, range)` and `maxSatisfying(versions, range)` — no new dependency. `writeKitsBlock` writes keys and values double-quoted (`JSON.stringify`), objects for entries with `alias` as `{ source: "…", alias: … }` inline. The block ends at the next line that starts without whitespace and is not a comment-in-block (a comment line followed by more indented lines stays in the block). `approvalsFile(home?)` defaults to `path.join(druckformHome(), "approvals.yaml")`; keep the `home` parameter meaning "the druckform folder's parent" for 3a's tests unchanged (`approvalsFile(home)` = `<home>/.druckform/approvals.yaml`).
- [ ] **Step 4: Run, expect PASS**, plus `pnpm vitest run tests/unit/approvals.test.ts`.
- [ ] **Step 5: Commit** — `feat: kits: in druckform.yaml and kit sources`.

---

### Task 2: Lockfile

**Files:**
- Create: `src/kit/install/lockfile.ts`
- Test: `tests/unit/kit-lockfile.test.ts`

**Interfaces:**
- Consumes: `KitDeclaration`, `KitSource` (Task 1); `Permissions`, `parsePermissions` (3a).
- Produces:
  - `interface LockedKit { name: string; version?: string; resolved: string; registry?: string; integrity?: string; permissions: Permissions }` (`version`/`integrity` absent for folder kits; `registry` only for npm).
  - `lockfileOf(kitsFile: string): string` — `druckform.yaml` → sibling `druckform.lock`; `<home>/kits.yaml` → `<home>/kits.lock`.
  - `readLockfile(file: string): Map<string, LockedKit>` — empty when missing; error naming the file for `lockfileVersion` ≠ 1 or bad entries.
  - `writeLockfile(file: string, kits: Map<string, LockedKit>): void` — sorted by name, `lockfileVersion: 1` first.
  - `lockMatches(decl: KitDeclaration, locked: LockedKit): boolean` — npm: `satisfies(locked.version, range)`; git: `resolved` is `git+<url>#<sha>` with the declared url, and `locked.ref` equals the declared ref; tgz/folder: `resolved === "file:" + realpath`.

Add `ref?: string` to `LockedKit` for git entries (the declared tag or commit).

- [ ] **Step 1: Tests** — round trip of the spec's example (three kits) gives identical maps and file text sorted by name; `lockfileVersion: 2` → throws `/lockfileVersion/`; `lockMatches` npm `^1.2.0` vs `1.2.3` true, vs `2.0.0` false; git changed ref false; folder moved false.
- [ ] **Step 2: FAIL**, **Step 3: implement**, **Step 4: PASS** (`pnpm vitest run tests/unit/kit-lockfile.test.ts`).
- [ ] **Step 5: Commit** — `feat: kit lockfile`.

---

### Task 3: Safe unpacking and the cache

**Files:**
- Create: `src/kit/install/unpack.ts`, `src/kit/install/cache.ts`
- Modify: `package.json` (add `"tar": "^7"` to dependencies; `pnpm install` from repo root)
- Test: `tests/unit/kit-unpack.test.ts`, `tests/unit/kit-cache.test.ts`

**Interfaces:**
- Produces:
  - `unpackKit(tgz: string, target: string, opts: { npmLayout: boolean }): void` — with `npmLayout` every entry must start with `package/`, which is stripped. Throws `UnpackError` naming the entry.
  - `class UnpackError extends Error`
  - `integrityOf(tgz: string): string` — `sha512-<base64>` of the file bytes (same form npm reports).
  - `cacheDir(name: string, version: string, integrity: string): string` — `<home>/kits/<name>/<version>-<first 12 hex of the sha512>/` (scoped names keep their `@scope/` folder).
  - `storeInCache(tgz: string, name: string, version: string, integrity: string, npmLayout: boolean): string` — unpacks into a temp folder next to the target, writes `.druckform-digest` (sha256 over sorted relative paths + sizes + file bytes), renames into place, makes files `0o444` and folders `0o555`. Returns the folder. Already present and verified → returns it without writing.
  - `verifyCached(dir: string): boolean` — recomputes the digest and compares.

- [ ] **Step 1: Tests.** Build tarballs in the test with `tar.c` (node-tar) into a temp folder:
  - `unpack rejects a symlink pointing outside` (`package/x -> ../../etc`) → `UnpackError` `/x/`.
  - `unpack keeps a symlink inside the kit` (`package/node_modules/a -> ../lib/a`) → link exists after unpack.
  - `unpack skips node_modules/.bin` → `package/node_modules/.bin/tool` absent.
  - `unpack rejects a hard link`, `an absolute path`, `a .. path`, `a fifo` (header type `6`), `an entry outside package/` (npm layout) — each `UnpackError`.
  - `cacheDir` for `@a/b-kit`, `1.2.3`, `sha512-…` ends with `kits/@a/b-kit/1.2.3-<12 hex>`.
  - `storeInCache` result is not writable (`fs.accessSync(dir, W_OK)` throws) and `verifyCached` is true; after `chmod` + editing one file, `verifyCached` is false (Review Focus 4).
- [ ] **Step 2: FAIL**, **Step 3: implement** with node-tar's `t`/`x` and an `onentry`/`filter` that checks every entry before any byte is written (list first, then extract). Link targets are resolved relative to the entry's folder and must stay inside the target.
- [ ] **Step 4: PASS** (`pnpm vitest run tests/unit/kit-unpack.test.ts tests/unit/kit-cache.test.ts`).
- [ ] **Step 5: Commit** — `feat: safe kit unpacking and the shared kit cache`.

---

### Task 4: Fetching from npm, git, `.tgz` and folders

**Files:**
- Create: `src/kit/install/fetch.ts`
- Test: `tests/integration/kit-fetch.test.ts`

**Interfaces:**
- Consumes: `KitSource` (T1), `LockedKit` (T2), `integrityOf` (T3).
- Produces:
  - `interface Fetched { kind: KitSource["kind"]; tgz?: string; folder?: string; npmLayout: boolean; resolved: string; registry?: string; ref?: string; origin: string }` — `tgz` for npm/git/tgz (a temp file the caller deletes), `folder` for folder kits.
  - `fetchKit(name: string | undefined, source: KitSource, opts: { cwd: string; locked?: LockedKit }): Promise<Fetched>`
  - `originOf(f: Fetched): string` (same as `f.origin`): npm → registry URL with trailing `/`; git → `git+<url>`; tgz/folder → `file:<real path>`.
  - `class FetchError extends Error`

Behaviour:
- **npm:** registry = `npm config get <scope>:registry` (if scoped and set) else `npm config get registry`, run with `cwd` = the project folder so its `.npmrc` applies. With `locked`, fetch `name@locked.version` from `locked.registry` (pass `--registry`). Else run `npm view <name>@<range> version --json` and pick the highest; then `npm pack <name>@<version> --ignore-scripts --json --pack-destination <tmp>`. `resolved = npm:<name>@<version>`. `npmLayout: true`.
- **git:** `git ls-remote <url> <ref>` (and `<ref>^{}` for annotated tags); a 40-hex ref is used as is. Then `git clone --depth 1 --no-checkout` + `git fetch --depth 1 origin <sha>` into a temp folder, `git archive --format=tar.gz --prefix=package/ <sha> -o <tmp>.tgz`. `resolved = git+<url>#<sha>`, `ref` = declared ref, `npmLayout: true`.
- **tgz:** the file itself (copied to temp), `resolved = file:<real path>`, `npmLayout: true`.
- **folder:** `folder` = real path; `resolved = file:<real path>`, `npmLayout: false`.
- A missing `npm`/`git` (`ENOENT`) → `FetchError` `"npm is needed to install kits from npm. Install Node.js with npm."` / `"git is needed to install kits from git. Install git."`
- With `locked.integrity`, a mismatch of `integrityOf(tgz)` → `FetchError` naming the kit, the expected and the actual checksum.
- No command is ever run with a shell; every child gets `--ignore-scripts` where npm accepts it, and `GIT_TERMINAL_PROMPT=0`.

- [ ] **Step 1: Tests** (no network):
  - `npm pack of a local folder spec` — create a kit folder, call the npm path with `source = { kind: "npm", range }` replaced by the test hook `opts.npmSpecOverride = <folder>`; expect a `.tgz` with `package/package.json`. (Add `npmSpecOverride?: string` to opts, documented as test-only, which replaces `<name>@<version>` in `npm pack` and skips `npm view`.)
  - `git from a file:// repo at a tag` — init a repo in temp, commit a kit, tag `v1.0.0`; fetch → `resolved` = `git+file://…#<sha>`; fetching twice gives the same `integrityOf`.
  - `git ref that does not exist` → `FetchError` `/v9/`.
  - `tgz integrity mismatch with locked` → `FetchError` `/checksum/`.
  - `folder resolves symlinked path to real path`.
- [ ] **Step 2: FAIL**, **Step 3: implement** (`execFile` with `{ cwd, env }`, temp folders under `os.tmpdir()`), **Step 4: PASS** (`pnpm vitest run tests/integration/kit-fetch.test.ts`).
- [ ] **Step 5: Commit** — `feat: fetch kits from npm, git, packed files and folders`.

---

### Task 5: Kit checks and supported druckform versions

**Files:**
- Create: `src/kit/versions.ts`, `src/kit/install/check.ts`
- Modify: `src/kit/loader.ts` (`readPackage` reads `druckform.versions`; `KitEntry.versions?: string[]`), `kits/consulting/package.json` (`"druckform": { "versions": ["0.8"] }`)
- Test: `tests/unit/kit-versions.test.ts`, `tests/integration/kit-check.test.ts`

**Interfaces:**
- Consumes: `bundleRestricted`, `BundleError` (3a), `loadKit` internals.
- Produces:
  - `checkVersions(kit: string, versions: string[] | undefined, druckform: string): { level: "ok" | "warning" | "error"; message?: string }` — `versions` undefined → error `Kit '<name>' does not say which druckform versions it supports. Add "druckform": { "versions": ["<major.minor>"] } to its package.json.`
  - `checkKit(dir: string, expectedName: string | undefined): Promise<{ name: string; version?: string; permissions: Permissions; hasCode: boolean; warnings: string[] }>` — throws `KitCheckError` for: package.json name ≠ `expectedName` (`Kit '<expected>' is listed, but <dir> contains '<actual>'.`), version error, a symlink pointing outside the kit (folder kits; walk the tree, `node_modules/.bin` skipped), a library not in the kit (the Global Constraints message; detect from 3a's `BundleError` for an import that cannot be resolved or resolves outside the limit), format errors from the kit loader.
  - `DRUCKFORM_VERSION: string` — druckform's own version (reuse the existing constant if there is one, else read package.json once).

Bundled kits are not version-checked (they ship with this druckform); `consulting` gets `["0.8"]` because 3b ships in 0.8.

- [ ] **Step 1: Tests.** Version table:

| druckform | versions | expected |
|---|---|---|
| 0.8.1 | ["0.8"] | ok |
| 0.8.1 | ["0.7"] | error |
| 1.2.0 | ["1.1"] | warning |
| 1.2.0 | ["2.0"] | error |
| 0.8.0 | undefined | error with the "does not say" message |

  Checks: name mismatch → message with both names (Review Focus 3); a component importing `left-pad` with no `node_modules/left-pad` → the verbatim missing-library message with `left-pad` and the component path; the same kit with `node_modules/left-pad/index.js` → passes; a symlink `x -> /etc` in a folder kit → error; `hasCode` true for a kit with a `.ts` component, false for declarative only.
- [ ] **Step 2: FAIL**, **Step 3: implement**, **Step 4: PASS** (`pnpm vitest run tests/unit/kit-versions.test.ts tests/integration/kit-check.test.ts`; kit-code tests that bundle run on every Node — bundling does not need 26).
- [ ] **Step 5: Commit** — `feat: check kits before installing them`.

---

### Task 6: Loading installed kits

**Files:**
- Create: `src/kit/install/installed.ts`
- Modify: `src/kit/loader.ts` (`KitEntry.install?: { origin: string; source: KitSource["kind"]; alias?: string; hasCode: boolean }`; `loadKitFolder(dir)` exported), `src/kit/loader.ts` `findKit` (alias lookup), `src/template/catalog.ts`, `src/commands/render.ts` (local warning)
- Test: `tests/integration/kit-installed.test.ts`

**Interfaces:**
- Consumes: T1–T5.
- Produces:
  - `installedKits(project: Project | undefined): { kits: KitEntry[]; listFile: string; lockFile: string }` — the project's list, or the user-wide list when there is no project. For each declaration: locked entry missing, or `lockMatches` false, or cache folder missing or `verifyCached` false, or folder missing → `Error`: `Kit '<name>' is listed in <file> but not installed. Run druck kit install.` A folder kit whose package name ≠ key → the T5 name message. Version check at load: error throws, warning goes into `KitEntry.warnings: string[]`.
  - `loadCatalog` adds installed kits after bundled ones. An installed kit with a bundled kit's name replaces it and gets the warning `The installed kit '<name>' replaces the kit bundled with druckform.`.
  - `findKit(name, kits)` also matches `install.alias`.
  - `localKitWarning(kits: KitEntry[]): string | undefined` — the verbatim Global Constraints text for kits with `install`, `undefined` when none; render adds it as one warning finding when LaTeX is not contained (`process.env.DRUCKFORM_LATEX_CONTAINMENT !== "landlock"`) and the document used at least one installed kit.

- [ ] **Step 1: Tests:** a project with a `file:` `.tgz` kit installed into the cache by calling T3/T4 directly (no command yet) renders `components` listing the kit's component; deleting the cache folder → the "not installed" error; editing a cached file (after chmod) → same error (Review Focus 4); a folder kit is read in place (edit a template file, the next `loadCatalog` sees it); alias `brand` resolves in `findKit`; an installed `@druckform/consulting-kit` replaces the bundled one with the warning; render of a document using an installed kit has exactly one finding matching `/installed from outside druckform/` when containment is unset, none when `DRUCKFORM_LATEX_CONTAINMENT=landlock`, none for a document using only bundled kits.
- [ ] **Step 2: FAIL**, **Step 3: implement**, **Step 4: PASS** (`pnpm vitest run tests/integration/kit-installed.test.ts` and the whole unit suite: `pnpm vitest run tests/unit`).
- [ ] **Step 5: Commit** — `feat: load installed kits from the lockfile`.

---

### Task 7: Approving kits

**Files:**
- Modify: `src/sandbox/approvals.ts`, `src/sandbox/sandbox.ts`, `src/commands/approve.ts`, `src/commands/render.ts`, `src/commands/preview-component.ts`
- Test: `tests/unit/approvals.test.ts` (extend), `tests/integration/kit-approval.test.ts`

**Interfaces:**
- Consumes: `KitEntry.install` (T6), `covers`, `describePermissions`, `Asker` (3a).
- Produces:
  - `kitApprovalKey(name: string, origin: string): string` — `` `${name} ${origin}` ``.
  - `isKitApproved(name: string, origin: string, p: Permissions, home?: string): boolean`
  - `storeKitApproval(name: string, origin: string, p: Permissions, home?: string): void`
  - `storeApproval` (3a) keeps every top-level key other than `projects` (fix: read the whole document, replace `projects`, write back).
  - `kitsNeedingApproval(kits: KitEntry[], home?: string): KitEntry[]` — installed kits with code (`KitEntry.install.hasCode`, set in T6 with T5's check) whose `grantsAnything(permissions)` and not `isKitApproved`.
  - `ensureKitsApproved(kits: KitEntry[], asker: Asker | undefined, home?: string): Promise<void>` — asks per kit (`Allow kit '<name>' from <origin> to: <describePermissions>? [y/N]`); without an asker throws `ApprovalError` naming `druck approve`.
  - Sandbox: in `granted` mode, an owner of kind `kit` whose kit has `install` and grants anything and is not approved → `ApprovalError` (the 3a pattern for projects).

Rule (my call, from the spec's "every kit whose code they load"): `render` and `preview-component` check every installed kit **the project lists** that has code and grants anything, before resolving, like 3a checks the whole project. Listing a kit is the declaration of use.

- [ ] **Step 1: Tests:**
  - `storeApproval keeps kits` — store a kit approval, then a project approval; both present.
  - `same name, other origin is not approved` — approve `@a/x-kit` from `https://registry.npmjs.org/` for `network`; `isKitApproved("@a/x-kit", "git+https://evil/x.git", network)` false.
  - `update dropping a permission is covered; adding network is not` (Review Focus 5).
  - Integration: render (no TTY) of a project with an installed kit that declares `network` → exit code ≠ 0, error mentions `druck approve` and the kit name; after `storeKitApproval` it renders (Node ≥ 26 only, `describe.runIf`); `lint` of the same project needs no approval; a kit with only declarative components needs none; the sandbox refuses an unapproved installed kit when called directly in `granted` mode.
  - `druck approve` with a fake asker approves project and kits in one run (`approveCommand({ asker })`).
- [ ] **Step 2: FAIL**, **Step 3: implement**, **Step 4: PASS** (`pnpm vitest run tests/unit/approvals.test.ts tests/integration/kit-approval.test.ts`, under Node 26: `nvm exec 26 pnpm vitest run tests/integration/kit-approval.test.ts`).
- [ ] **Step 5: Commit** — `feat: approve installed kits per user, tied to name and origin`.

---

### Task 8: `druck kit add/remove/install/list`

**Files:**
- Create: `src/kit/install/commands.ts`
- Modify: `src/cli.ts`, `src/commands/kit-list.ts`
- Test: `tests/integration/kit-commands.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `kitAdd(arg: string, opts: { global: boolean; alias?: string; cwd: string; asker?: Asker }): Promise<number>`
  - `kitRemove(name: string, opts: { global: boolean; cwd: string }): number`
  - `kitInstall(opts: { global: boolean; cwd: string; asker?: Asker }): Promise<number>`
  - `kitListCommand(json, { cwd })` gains `source`, `version`, `cachedAt`, `permissions`, `approved` per kit.

Behaviour:
- Target list: `-g` or no project → `<home>/kits.yaml` (created on first add; message `Added '<name>' for this user (no druckform.yaml here).` when there is no project); else the project's `druckform.yaml`.
- `add`: parse spec → for bare npm names resolve `^<latest>`; fetch (T4) → check (T5) → store in cache (T3; folder kits are not copied) → `writeKitsBlock` + `writeLockfile` → if a terminal and the kit needs approval: ask (T7); no terminal: print `Kit '<name>' wants to: <list>. Run druck approve to allow it.` Warn on Node < 26 when `hasCode`: `Kit '<name>' has code components; they run only on Node 26 or later.` Temp files are removed on every path.
- `remove`: removes from list and lockfile; unknown name → exit 1 naming the file. The cache is never touched (Review Focus 2).
- `install`: for each declaration, use the locked entry when `lockMatches`, else resolve anew; fetch only what is not cached and verified; re-fetched content must match `integrity`. Writes the lockfile when it changed. Then the approval step for all kits needing it.
- CLI: `druck kit add <spec> [-g|--global] [--alias <name>]`, `druck kit remove <name> [-g]`, `druck kit install [-g]`; exit 1 with the error text on any `FetchError`, `KitCheckError`, `UnpackError`.

- [ ] **Step 1: Tests** (temp project, `DRUCKFORM_HOME` temp, `.tgz` and folder kits made in the test, git via a `file://` repo):
  - `add tgz writes yaml and lock and keeps comments` — the yaml had `# team\ntemplate: report # default\n`; afterwards those lines are unchanged (Review Focus 1), lock has `integrity` and `version`.
  - `add folder is used in place` — lock `resolved: file:<real path>`, no cache folder created.
  - `add git at tag` — lock `resolved` ends with the sha, `ref: v1.0.0`.
  - `install on a fresh home reproduces the cache with the same integrity`.
  - `install refuses a changed tgz` (replace file content, same name) → exit 1, `/checksum/`.
  - `remove keeps the cache; a second project using the kit still loads it` (Review Focus 2).
  - `add without a terminal prints the approve hint` and exits 0.
  - `add outside a project writes the user list and says so`.
  - `add a kit missing druckform.versions fails and writes nothing` (yaml and lock unchanged).
  - `list --json shows source, version, approved`.
- [ ] **Step 2: FAIL**, **Step 3: implement**, **Step 4: PASS** (`pnpm vitest run tests/integration/kit-commands.test.ts`).
- [ ] **Step 5: Commit** — `feat: druck kit add, remove and install`.

---

### Task 9: Docker, docs, changeset, end-to-end

**Files:**
- Modify: `src/engine/run.ts`, `src/engine/docker-relay.ts`, `docs/extending-druckform.md`, `README.md`, `tests/e2e/in-container.sh` (and the fixture it uses), `tests/unit/docker-relay.test.ts`
- Create: `.changeset/kit-install.md` (minor)

**Interfaces:**
- Consumes: `installedKits`, `kitsNeedingApproval` (T6, T7), `druckformHome` (T1).
- Produces: `DockerArgsSpec.druckformHome?: string`, `DockerArgsSpec.readOnlyDirs?: string[]`, `DockerArgsSpec.readOnlyFiles?: string[]`.

Behaviour:
- The relay sets `-e DRUCKFORM_HOME=<host druckform home>` and mounts read-only at the same path: `approvals.yaml` (replacing 3a's `/root/.druckform/approvals.yaml` mount), `kits.yaml` and `kits.lock` when they exist, and the cache folder of every installed kit the render's project (or the user list) uses, plus every folder kit.
- Approved `env` names of those kits are passed with `-e NAME`, like the project's.
- Before relaying, the host checks kit approvals with `kitsNeedingApproval`; unapproved → the same refusal path as 3a's project refusal (including `--json`).
- Docs (`docs/extending-druckform.md`): a "Publishing a kit" part — `druckform.versions`, `druckform.permissions`, shipping libraries (`dependencies` + `bundleDependencies` for npm/`.tgz`; commit `node_modules` or pre-bundle for git), the symlink rule. README: `kit add/remove/install`, `druckform.lock` in version control, per-user approval, the "Limits" list from the spec verbatim in meaning.
- Changeset: minor, one paragraph naming the commands and the lockfile.
- e2e probe: a project with a `.tgz` kit added via `druck kit add` (on the host side of the script, with `DRUCKFORM_HOME` temp), approved by writing `approvals.yaml` through `storeKitApproval` (node one-liner against dist), renders in Docker; the kit's component that reads `/etc/hostname` without `readProject` gets the 3a denial.

- [ ] **Step 1: Unit tests** — relay args contain `-e DRUCKFORM_HOME=/h`, `-v /h/approvals.yaml:/h/approvals.yaml:ro`, and `-v <cache>:<cache>:ro` for a used kit; an approved kit `env: [ACME_TOKEN]` adds `-e ACME_TOKEN`.
- [ ] **Step 2: FAIL**, **Step 3: implement**, **Step 4: PASS** (`pnpm vitest run tests/unit/docker-relay.test.ts`).
- [ ] **Step 5: e2e** — `env -u DRUCKFORM_TEMPLATES_DIR ./tests/e2e/run-e2e.sh kit-install` from the repo root → all checks pass, including the new probe; remove the image afterwards.
- [ ] **Step 6: Full verification** — from the repo root: `pnpm biome check .` → 0; `pnpm -w build` → 0; `env -u DRUCKFORM_TEMPLATES_DIR pnpm -w test` on Node 24 and `nvm exec 26` for unit+integration → all pass.
- [ ] **Step 7: Commit** — `feat: installed kits in Docker renders; docs and changeset`.
