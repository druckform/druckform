# Kits step 3a: restricted process Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run every code component that is not bundled with druckform in its own restricted Node process with only its declared permissions, and let the user approve a project's permissions once.

**Architecture:** A `Sandbox` per `druck` command maps each component to an owner (a non-bundled kit, the project, `DRUCKFORM_TEMPLATES_DIR`, or trusted bundled code). For a restricted owner, the main process bundles the component with esbuild in memory and sends it to one child Node process per owner, started with `--permission` flags derived from the owner's permissions. A worker thread owns the child; the main thread blocks on `Atomics.wait`, so rendering stays synchronous, and answers `ctx` callbacks while it waits.

**Tech Stack:** TypeScript 6, Node 22.13+/24/26 permission model, esbuild, zod, vitest 5, yargs, Biome 2.

**Spec:** `docs/superpowers/specs/2026-12-18-kit-restricted-process-design.md` (approved 2026-12-18)

## Global Constraints

- Work in `packages/druckform` unless a path says otherwise. Run tests with `pnpm vitest run <file>` from `packages/druckform`, with `DRUCKFORM_TEMPLATES_DIR` unset (`env -u DRUCKFORM_TEMPLATES_DIR`).
- Before every commit, from the repo root: `pnpm biome check .` and `pnpm -w build` both exit 0. Stage files by explicit path. Never stage `docs/comments.md`.
- Node 26 is installed with nvm at `~/.nvm/versions/node/v26.15.1/bin/node`; Node 22 at `~/.nvm/versions/node/v22.23.5/bin/node`. Tests marked "Node 26" run with `PATH=$HOME/.nvm/versions/node/v26.15.1/bin:$PATH pnpm vitest run <file>` and are `it.runIf(nodeMajor >= 26)` in the suite.
- In tests, unset env vars with `Reflect.deleteProperty(process.env, NAME)`, never by assigning `undefined`.
- Permission keys, exactly: `network`, `readProject`, `writeProject`, `programs` (booleans) and `env` (list of variable names). In `druckform.yaml` under `permissions:`; in a kit's `package.json` under `druckform.permissions`.
- Limits: a call taking longer than **30 s** kills the process ("did not finish within 30 s"); heap capped with `--max-old-space-size=512`. A killed process is not restarted within the same command (except a `preview-component --watch` reload).
- Approvals file: `~/.druckform/approvals.yaml`, keyed by the real path of the project folder. Only `render` and `preview-component` need approval. `druck approve` refuses without a terminal and has no `--yes`.
- `ctx.permissions: { network, readProject, writeProject, programs: boolean; env: string[] }` — what the process was started with; bundled components get every flag `true` and `env: []`.
- Bundled code (`<package>/templates`, `<package>/kits`) keeps the current in-process loader, temp files included. Do not change `src/component/typescript.ts` behaviour for it.
- `engines.node` becomes `>=22.13`. Docker image `node:26-trixie-slim` in both stages.
- No client context in code, commits or docs.

## Review Focus

1. A component that throws (its own error or zod validation) inside the child must show the same message as today, not a channel error. — Task 5 test `component errors keep their message`.
2. A `ctx` callback that throws in the main process (e.g. `ctx.color("nope")`) must surface as the component's error, and the bridge must stay usable for the next call. — Task 5 test `a throwing callback becomes the component's error`.
3. Two documents rendered in one command (multi-file, or `preview --watch` reloads) must not leak processes: after `sandbox.close()` no child remains. — Task 6 test `close kills every child`.
4. A project with permissions but no code components never asks for approval, also in `render`. — Task 2 test `no code, no approval`.
5. Symlinked component file pointing outside the bundling limit is rejected even when its name looks local. — Task 4 test `rejects a symlink leaving the limit`.

---

### Task 1: Permission declarations

**Files:**
- Create: `src/sandbox/permissions.ts`
- Modify: `src/project/project.ts` (key `permissions`), `src/kit/loader.ts` (read `package.json` → `druckform.permissions`), `package.json` (`engines.node` → `>=22.13`)
- Test: `tests/unit/permissions.test.ts`, extend `tests/unit/project.test.ts` (or the existing project loader test file) and `tests/unit/kit-loader.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface Permissions { network: boolean; readProject: boolean; writeProject: boolean; programs: boolean; env: string[] }
  export const NO_PERMISSIONS: Permissions;            // all false, env []
  export const ALL_PERMISSIONS: Permissions;           // all true, env [] (bundled code's ctx.permissions)
  export function parsePermissions(raw: unknown, where: string): Permissions; // throws Error(`${where}: ...`)
  export function grantsAnything(p: Permissions): boolean;
  export function covers(approved: Permissions, requested: Permissions): boolean; // requested ⊆ approved
  export function describePermissions(p: Permissions): string[]; // one line per granted permission
  export function childNodeArgs(p: Permissions, o: { readDirs: string[]; projectDir: string; nodeMajor: number }): string[];
  export function childEnv(p: Permissions, env: NodeJS.ProcessEnv): Record<string, string>;
  ```
  `Project.permissions: Permissions` (always set; `NO_PERMISSIONS` when absent). `KitEntry.permissions: Permissions`.

- [ ] **Step 1: Write failing tests** in `tests/unit/permissions.test.ts`:
  - `parsePermissions(undefined, "x")` and `parsePermissions(null, "x")` equal `NO_PERMISSIONS`.
  - `parsePermissions({ network: true, env: ["A_KEY"] }, "f.yaml")` → `{ network: true, readProject: false, writeProject: false, programs: false, env: ["A_KEY"] }`.
  - Errors (`toThrow` with these substrings): `{ net: true }` → `"f.yaml: unknown key 'permissions.net'. Allowed: 'network', 'readProject', 'writeProject', 'programs', 'env'."`; `{ network: "yes" }` → `"'permissions.network' must be true or false"`; `{ env: "A" }` and `{ env: ["a b"] }` → `"'permissions.env' must be a list of environment variable names"`; `[]` → `"'permissions' must be a map"`.
  - `covers`: approved `{network}` covers requested `{}` and `{network}`, not `{network, programs}`; approved `env: ["A","B"]` covers `["B"]`, not `["C"]`.
  - `describePermissions({ ...NO_PERMISSIONS, programs: true })` contains a line with `"can do anything you can"`.
  - `childNodeArgs(NO_PERMISSIONS, { readDirs: ["/k"], projectDir: "/p", nodeMajor: 26 })` equals `["--permission", "--max-old-space-size=512", "--allow-fs-read=/k"]`.
  - With all permissions and `nodeMajor: 26`, the args also contain `"--allow-net"`, `"--allow-fs-read=/p"`, `"--allow-fs-write=/p"`, `"--allow-child-process"`; with `nodeMajor: 24` the same but without `"--allow-net"` (the flag does not exist there). Never `--allow-worker`, `--allow-addons`, `--allow-wasi`.
  - `childEnv({ ...NO_PERMISSIONS, env: ["A"] }, { A: "1", B: "2", PATH: "/bin" })` → `{ A: "1" }`; with `programs: true` → `{ A: "1", PATH: "/bin" }`; a named but unset variable is absent.
  - Project loader: `permissions: { readProject: true }` in `druckform.yaml` is read; an unknown key error now lists `'template', 'style', 'permissions'`.
  - Kit loader: a fixture kit whose `package.json` has `"druckform": { "permissions": { "network": true } }` gets `permissions.network === true`; a bad value errors naming the kit's `package.json`.
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/permissions.test.ts tests/unit/kit-loader.test.ts` and the project test. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the interfaces above. Env names match `/^[A-Za-z_][A-Za-z0-9_]*$/`. `childNodeArgs` takes paths as given (callers pass real paths).
- [ ] **Step 4: Run** the same tests. Expected: PASS. Then the whole suite: PASS.
- [ ] **Step 5: Commit** `feat: permission declarations for projects and kits`.

### Task 2: Approvals and `druck approve`

**Files:**
- Create: `src/sandbox/approvals.ts`, `src/commands/approve.ts`
- Modify: `src/cli.ts` (top-level `approve` command with `--dir`)
- Test: `tests/unit/approvals.test.ts`, `tests/integration/approve.test.ts`

**Interfaces:**
- Consumes: Task 1 `Permissions`, `covers`, `grantsAnything`, `describePermissions`; `findProjectFile`, `loadProject`.
- Produces:
  ```ts
  export class ApprovalError extends Error {}
  export function approvalsFile(home?: string): string;                      // <home>/.druckform/approvals.yaml
  export function isApproved(projectDir: string, p: Permissions, home?: string): boolean; // realpath key, covers()
  export function storeApproval(projectDir: string, p: Permissions, home?: string): void;
  export function projectHasCode(project: Project): boolean;                // .ts/.js/.mjs in components/ or templates/*/components/
  export function needsApproval(project: Project, home?: string): boolean;  // hasCode && grantsAnything && !isApproved
  export interface Asker { interactive: boolean; ask(question: string): Promise<boolean> }
  export function terminalAsker(): Asker;                                     // interactive = stdin.isTTY && stdout.isTTY; y/N prompt
  export async function ensureProjectApproved(project: Project, asker: Asker, home?: string): Promise<void>; // throws ApprovalError
  export async function approveCommand(opts: { dir?: string; asker?: Asker; home?: string }): Promise<number>;
  ```

- [ ] **Step 1: Write failing tests.**
  - `storeApproval` then `isApproved` with the same and a smaller list → true; with an added permission → false; via a symlinked path to the same folder → true (realpath key).
  - The file is YAML under `<home>/.druckform/approvals.yaml`; a missing file means nothing approved; an unreadable/invalid file is an `ApprovalError` naming the file.
  - `no code, no approval`: a project with `permissions: { network: true }` and only YAML components → `needsApproval` false, and `ensureProjectApproved` resolves without calling `ask`.
  - `ensureProjectApproved` with `interactive: false` throws `ApprovalError` whose message contains the project folder, every line of `describePermissions`, and ``Run `druck approve` in a terminal in <folder>``.
  - With `interactive: true` and `ask` → true: stores the approval and resolves; → false: throws `ApprovalError("Permissions not approved; nothing was rendered.")`.
  - `approveCommand` with `interactive: false` returns 1 and prints `druck approve needs a terminal. Run it yourself in a terminal.`; outside a project it returns 1 with `No druckform.yaml found`; a project granting nothing prints `This project asks for no permissions.` and returns 0.
- [ ] **Step 2: Run** the two test files. Expected: FAIL.
- [ ] **Step 3: Implement.** The prompt text: the folder, the permission lines, then `Allow these permissions for <folder>? [y/N] `. Tests inject `home` (a temp dir) and an `Asker`; production uses `os.homedir()` and `terminalAsker()`.
- [ ] **Step 4: Run** the tests, then the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat: druck approve and stored project approvals`.

### Task 3: Schema checks behind an interface

A pure refactor: `doctor`'s compatibility check and `lint` stop touching zod schemas directly, so a restricted component (whose schema lives in the child) can answer the same questions.

**Files:**
- Create: `src/component/schema-checks.ts`
- Modify: `src/sdk/types.ts` (`ComponentDef.checks`, `ComponentDef.schema` optional), `src/component/typescript.ts`, `src/component/declarative.ts` (attach `checks`), `src/component/compat.ts`, `src/commands/lint.ts`
- Test: `tests/unit/schema-checks.test.ts`; existing compat/doctor/lint tests stay green unchanged

**Interfaces:**
- Produces:
  ```ts
  export type SchemaIssues = Array<{ code: string; expected?: string; message: string; path: PropertyKey[] }>;
  export interface SchemaChecks {
    paramNames(): string[] | undefined;                           // today's readParams: undefined unless a plain object (through pipe/readonly)
    issues(param: string, value: unknown): SchemaIssues | undefined; // [] accepted; undefined = cannot tell (throws/async)
    required(param: string): boolean | undefined;                 // today's isRequired
    parse(params: unknown): unknown;                              // schema.parse; throws Error with zod's message
  }
  export function localChecks(schema: z.ZodType): SchemaChecks;
  ```
  `ComponentDef.checks: SchemaChecks` (required); `ComponentDef.schema?: ZodObject<ZodRawShape>` (absent for restricted components; doc comment says so).

- [ ] **Step 1: Write failing tests** for `localChecks` on a small zod object: `paramNames()` → `["title","n"]`; a `z.object(...).transform()` → `undefined`; `issues("n", "x")` non-empty with `code: "invalid_type"`; `issues("n", "3")` → `[]` for `z.coerce.number()`; `required("title")` true for `z.string()`, false for `.optional()`; `parse` throws with the zod message.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by moving the zod-walking code out of `compat.ts`; `compat.ts` keeps `Param = { name, json }` and calls `def.checks`. `lint.ts` calls `entry.def.checks.parse(...)`.
- [ ] **Step 4: Run** the new test and the whole suite (compat, doctor, lint tests unchanged). Expected: PASS.
- [ ] **Step 5: Commit** `refactor: schema checks behind an interface`.

### Task 4: Bundling restricted code

**Files:**
- Create: `src/sandbox/bundle.ts`
- Test: `tests/unit/sandbox-bundle.test.ts`

**Interfaces:**
- Produces: `export async function bundleRestricted(sourcePath: string, limitDir: string): Promise<string>` — ESM code as a string; nothing written to disk. `export class BundleError extends Error {}`.

- [ ] **Step 1: Write failing tests** (temp folders):
  - A component importing `zod`, `@druckform/core` and a sibling `./util.ts` bundles; the code contains no `import` of `zod` or `@druckform/core` (inlined) and keeps `node:fs` external.
  - `rejects an import leaving the limit`: `../../outside.ts` → `BundleError` containing `"../../outside.ts"` and `"outside"` + the limit folder.
  - `rejects a symlink leaving the limit`: `./link.ts` is a symlink to a file outside → `BundleError`.
  - A bare `left-pad` installed in `<limit>/node_modules` bundles; one only in a `node_modules` above the limit → `BundleError` containing `"left-pad"`.
  - No file named `.druckform-tmp-*` appears in the component's folder.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with esbuild `write: false`, `platform: "node"`, `target: "node22"`, alias `@druckform/core` as `typescript.ts` does, zod bundled (not external), Node built-ins external, and an `onResolve`/`onLoad` check that `fs.realpathSync(file)` lies inside `fs.realpathSync(limitDir)`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: bundle restricted component code in memory`.

### Task 5: Child process and synchronous bridge

**Files:**
- Create: `src/sandbox/child.ts` (child entry), `src/sandbox/bridge-worker.ts` (worker thread), `src/sandbox/process.ts` (main side), `src/sandbox/messages.ts` (message types)
- Modify: `tsup.config.ts` (entries `sandbox-child` and `sandbox-bridge` in `dist/`)
- Test: `tests/integration/sandbox-process.test.ts`

**Interfaces:**
- Consumes: Task 1 `childNodeArgs`, `childEnv`; Task 3 `SchemaChecks`, `localChecks`; Task 4 output.
- Produces:
  ```ts
  export interface OwnerInfo { label: string; declaredIn: string; permissions: Permissions; readDirs: string[]; projectDir: string }
  export class SandboxError extends Error {}
  export class RestrictedProcess {
    constructor(owner: OwnerInfo);                 // starts nothing yet
    load(sourcePath: string, bundle: string): ComponentDef; // render/checks call the child; schema absent
    close(): void;                                 // kills child and worker; idempotent
  }
  ```
  `label` names the owner in errors (e.g. `kit '@acme/x'`, `the project /p`); `declaredIn` is where permissions are declared (`/p/druckform.yaml` or `<kit>/package.json`).

Design, fixed by this plan:
- The child is spawned with `[...childNodeArgs(...), "--allow-fs-read=<child script>", <child script>]`, `env: childEnv(...)`, `stdio: ["ignore", "pipe", "pipe", "ipc"]`, `serialization: "advanced"` (keeps `undefined`); its stdout and stderr are piped to druckform's stderr. Verified on Node 22 and 26: IPC and `import("data:text/javascript,...")` work under `--permission`.
- The child evaluates each bundle with `import("data:text/javascript," + encodeURIComponent(code))`, validates exports like `typescript.ts` (`schema`, `meta`, `render`), and answers `load` with `{ meta (form defaulted), jsonSchema, requiredTokens: string[], preamble? }`, computed as `typescript.ts` does.
- Every message has a numeric `id`; replies carry the `id` they answer, and the main side rejects a reply with an unknown or already answered id.
- Calls are synchronous for the main thread: it posts to the worker, then `Atomics.wait`s on a `SharedArrayBuffer` with the remaining time of the 30 s budget; the worker relays child messages back. A child message may be a `ctx` callback: the main thread runs it, posts the result (or the thrown error's message), and waits again, until the final reply.
- `ctx` sent to the child: `style`, `frontmatter`, `frontmatterData`, `profile`, `includeDrafts`, `templateDir`, `refTypes`, `directiveContent`, `plainContext`, and `permissions` (the owner's). Callbacks, exactly: `token`, `color`, `asset`, `resolveSection`, `label`, `glossary.keyOf`, `glossary.lookup`, `glossary.use`, `glossary.claimTargets`, plus `glossary.hasGlossary` and `glossary.entries` sent as data. Any other callback name from the child is a `SandboxError`.
- `checks` ops (`paramNames`, `issues`, `required`, `parse`) run `localChecks(schema)` in the child.
- On Node < 26, an owner that is a kit (label starts with `kit `) is refused before spawning: `SandboxError("Kit '<name>' contains code and needs Node 26 or later; this is Node <version>.")`.

- [ ] **Step 1: Write failing tests** (fixture components written to temp folders, bundled with Task 4):
  - Load + render of a component using `ctx.token`, `ctx.asset`, `ctx.glossary.use` returns the same string as `loadTypeScriptComponent` + `render` with `testCtx()` (`tests/helpers/render-component.ts`).
  - `component errors keep their message`: a component throwing `new Error("bad title")` → render throws an Error with message `"bad title"`; a zod failure → same message as the in-process loader gives.
  - `a throwing callback becomes the component's error`: `ctx.color("nope")` where the main ctx throws `Unknown colour token 'nope'` → render throws containing that message; a second render call on the same process succeeds.
  - `ctx.permissions` inside the child equals the owner's permissions.
  - `undefined` survives: a component returning `String(ctx.directiveContent)` with `directiveContent: undefined` gives `"undefined"`, not `"null"`.
  - Endless loop `while(true){}` → `SandboxError` containing the component file and `did not finish within 30 s`, after at most 31 s (`{ timeout: 40_000 }`); the timeout is a constructor option in tests (`callTimeoutMs`, default 30 000) so the test can use 2 000 ms.
  - Memory: a component allocating without bound → `SandboxError` naming the owner and the exit reason.
  - Access denied without the permission: reading `/etc/hosts` → error containing `readProject` hint text `Declare it under permissions in <declaredIn>`; writing → `writeProject`; `child_process.execSync("true")` → `programs`; with the permission declared each works (read/write inside `projectDir`).
  - Node 26 only: `net.connect` → error mentioning `network` (the error has no `permission` field; detect by `code === "ERR_ACCESS_DENIED"` and `/--allow-net/` in the message); with `network: true` the connection attempt is allowed (connect to a local `net.createServer` in the test).
  - Undeclared env variable reads as `undefined` in the child; a declared one has its value.
  - A reply with an id that was never sent, or answered twice, is rejected with a `SandboxError` and does not satisfy the pending call (drive the worker side with a fake child in a unit-style test in the same file).
  - `close()` leaves no child process (check `child.exitCode !== null || child.signalCode !== null` via an exposed `pid` probe with `process.kill(pid, 0)` throwing).
- [ ] **Step 2: Run** with Node 24 and with Node 26. Expected: FAIL.
- [ ] **Step 3: Implement.** In src (vitest) mode the child and worker scripts are `.ts`: build them once per process with esbuild into `os.tmpdir()/druckform-sandbox-<hash>/` and use those paths; in `dist/` use the tsup outputs. Access-denied hint: map `err.permission` `FileSystemRead` → `readProject`, `FileSystemWrite` → `writeProject`, `ChildProcess` → `programs`, net as above → `network`; text: `<message>. The component needs the permission '<name>'. Declare it under permissions in <declaredIn>.`
- [ ] **Step 4: Run** the test file on Node 24 and Node 26, then the whole suite on Node 24. Expected: PASS (Node-26-only tests skipped on 24).
- [ ] **Step 5: Commit** `feat: run component code in a restricted child process`.

### Task 6: Owners and the sandbox in the resolver

**Files:**
- Create: `src/sandbox/owners.ts`, `src/sandbox/sandbox.ts`
- Modify: `src/component/loader.ts`, `src/template/resolver.ts` (`opts.sandbox`), `src/latex/composer.ts` (`ctx.permissions = ALL_PERMISSIONS` for in-process entries), `src/sdk/types.ts` (`RenderCtx.permissions`), `tests/helpers/render-component.ts` (`testCtx` default `permissions`)
- Test: `tests/unit/sandbox-owners.test.ts`, `tests/integration/sandbox-equivalence.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 4, 5.
- Produces:
  ```ts
  export type Owner =
    | { kind: "trusted" }
    | { kind: "kit"; kit: KitEntry; dir: string }
    | { kind: "project"; project: Project }
    | { kind: "user"; dir: string };                    // DRUCKFORM_TEMPLATES_DIR
  export function ownerOf(entry: { sourcePath: string; templateDir: string }, ctx: OwnerContext): Owner; // throws SandboxError
  export interface OwnerContext { bundledDirs: string[]; project?: Project; userTemplatesDir?: string; kits: KitEntry[] }
  export type SandboxMode = "granted" | "none";
  export class Sandbox {
    constructor(opts: OwnerContext & { mode: SandboxMode });
    static fromCatalog(catalog: Catalog, mode: SandboxMode): Sandbox;
    load(entry: { sourcePath: string; templateDir: string }): Promise<ComponentDef>;
    close(): void;
  }
  ```
  `resolveTemplate(name, templates, { ..., sandbox?: Sandbox })`; without one it builds `Sandbox` in mode `"none"` from its own `kits`/`project` and `process.env.DRUCKFORM_TEMPLATES_DIR`, and closes nothing (the process exits with the command; children are killed on `process.on("exit")`).

Rules (spec "Owners"):
- Owner by `templateDir` (real paths): inside a bundled dir → trusted; equal to `project.dir` or inside `<project>/templates` → project; inside a non-bundled kit's `dir` → kit; inside `userTemplatesDir` → user. Then `sourcePath` must lie inside the owner's folder: kit dir; `<project>/components` or `<project>/templates`; `userTemplatesDir`. Otherwise `SandboxError("<sourcePath> is outside <owner folder>; a component's source must lie in the folder of the template or project that names it.")`.
- YAML components load in-process for every owner (`loadDeclarativeComponent`).
- Bundling limit: kit dir; `project.dir`; `userTemplatesDir`.
- Permissions per owner and mode: mode `"none"` → `NO_PERMISSIONS` for all; mode `"granted"` → kit: `kit.permissions`; project: `project.permissions`; user: `NO_PERMISSIONS`. `readDirs`: kit dir; `<project>/components` and `<project>/templates` (existing ones); `userTemplatesDir`.
- One `RestrictedProcess` per owner, created at its first code component, reused for the rest of the command.

- [ ] **Step 1: Write failing tests.**
  - `ownerOf` for each owner kind, the trusted case, and the outside-source error.
  - `close kills every child`: a sandbox loading components from two owners, then `close()` → no child alive.
  - `RenderCtx.permissions` is `ALL_PERMISSIONS` for a bundled component rendered through the composer.
  - Equivalence (`sandbox-equivalence.test.ts`): copy `templates/base` and `templates/examples` into a temp folder used as `userTemplatesDir`, and `kits/consulting` into a temp kits folder passed as `kitDirs`; render the LaTeX (no Tectonic) of `tests/e2e/fixtures/*.md` and of a document using every component's `meta.example`, once with the bundled catalog and once with the copies. The `.tex` strings are identical, apart from the template folder paths. Run on Node 26 (the copied kit has code); on Node < 26 assert the kit error from Task 5 instead. Find the existing composition entry the render tests use; add no test-only code to `src/`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** and wire `loadEntry` in `resolver.ts` through `sandbox.load(entry)`.
- [ ] **Step 4: Run** the new tests on Node 24 and 26, then the whole suite on Node 24. Expected: PASS.
- [ ] **Step 5: Commit** `feat: load non-bundled code components through the sandbox`.

### Task 7: Commands: approval, modes, watch, doctor note

**Files:**
- Modify: `src/commands/render.ts`, `src/commands/resolve-document.ts`, `src/commands/preview-component.ts`, `src/commands/doctor.ts`, `src/commands/lint.ts`, `src/commands/components.ts`, `src/commands/templates.ts` (pass a `Sandbox`; close it at the end)
- Test: `tests/integration/sandbox-commands.test.ts`

**Interfaces:**
- Consumes: Task 2 `ensureProjectApproved`, `needsApproval`, `terminalAsker`, `ApprovalError`; Task 6 `Sandbox`.

Behaviour:
- `render` and `preview-component`: after the catalog is loaded and before resolving, `await ensureProjectApproved(project, asker)` when there is a project; `ApprovalError` becomes an error finding with `component: "project"` and its message; then `Sandbox.fromCatalog(catalog, "granted")`.
- `lint`, `doctor`, `components`, `templates`: `Sandbox.fromCatalog(catalog, "none")`, no approval check.
- `doctor`: when `needsApproval(project)` is true, add a warning finding `component: "project"`: `The project's permissions are not approved yet, so its components ran without permissions. Run \`druck approve\` in a terminal in <folder>.`
- `preview-component --watch`: each reload closes the old `Sandbox` and creates a new one; when the project's permissions changed so that `needsApproval` is true again, it asks (terminal) or prints the `ApprovalError` and keeps watching.

- [ ] **Step 1: Write failing tests** with a temp project whose `components/net.ts` reads `ctx.permissions.readProject` and outputs it, and `druckform.yaml` with `permissions: { readProject: true }`; `HOME` pointed at a temp dir for the CLI runs (use `tests/helpers/run-command.ts`):
  - `druck render` without a terminal and without approval exits non-zero, writes no PDF, and the output contains ``druck approve``.
  - After `storeApproval`, `druck render` (or its LaTeX-only path used by other integration tests) outputs `true`.
  - `druck lint` and `druck components` succeed without approval; the component sees `readProject` false.
  - `druck doctor` shows the "not approved yet" warning.
  - A project without code components but with permissions renders without approval.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new test and the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat: approval for render and preview, no permissions for other commands`.

### Task 8: Docker, CI, docs

**Files:**
- Modify: `src/engine/run.ts` and `src/engine/docker-relay.ts` (approval before relaying, approvals mount, `-e NAME`), `Dockerfile` (repo root: `node:26-trixie-slim`, both stages), `.github/workflows/ci.yml` (add a Node 26 job running the unit and integration tests; existing jobs stay on 22), `tests/e2e/in-container.sh` (probes), `README.md`, `docs/extending-druckform.md`, `.changeset/kit-restricted-process.md` (minor)
- Test: extend `tests/unit/docker-relay.test.ts` (or the existing relay test file); Docker e2e via `env -u DRUCKFORM_TEMPLATES_DIR ./tests/e2e/run-e2e.sh <tag>` from the repo root

Behaviour:
- Before relaying `render` or `preview-component`, the host loads the project around the input document and runs `ensureProjectApproved(project, terminalAsker())`; an `ApprovalError` prints its message and exits 1 without starting Docker.
- `buildDockerArgs` gets `approvalsFile?: string` and `envNames?: string[]`: when the host file exists, `-v <file>:/root/.druckform/approvals.yaml:ro`; each approved project `env` name as `-e NAME` (value taken from the host environment by Docker). No flag or variable skips the check in the container.
- e2e probes (inside the image, Node 26): a project component without `network` fails to connect with the `network` hint; the same project with `network` declared and an approval file present renders; reading `/etc/hostname` without `readProject` fails.
- Docs: `README.md` (permissions, `druck approve`, Node 22/24 network note, Limits from the spec), `docs/extending-druckform.md` (declaring permissions in `druckform.yaml` and `package.json`, `ctx.permissions`, imports and bundling limit, what breaks), changeset with the upgrade lines from the spec's Compatibility section.

- [ ] **Step 1: Write failing tests** for `buildDockerArgs` (mount present only when the file exists, `:ro`, one `-e NAME` per approved env name) and for the relay refusing without approval (spawn not called, exit 1).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the relay, Dockerfile, CI job, probes and docs.
- [ ] **Step 4: Run** the suite, `pnpm biome check .`, `pnpm -w build`, and the Docker e2e. Expected: all pass, including the three new probes. Remove the e2e image afterwards.
- [ ] **Step 5: Commit** `feat: restricted process in Docker, Node 26 image, docs`.
