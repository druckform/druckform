# Kits step 3a: restricted process and permissions

**Date:** 2026-12-18
**Status:** Approved 2026-12-18
**Overview:** `2026-12-17-kits-overview.md` (section "Permissions", delivery step 3)
**Prototype:** `2026-12-17-kit-sandbox-prototype.md`

## Why

Since step 2, a project's own code components run inside druckform's process with every right the
user has. Kits from outside, which arrive in step 3b, would do the same. This step runs every code
component that is not bundled with druckform in its own restricted Node process, with only the
permissions it declared, and lets the user approve a project's permissions once.

Step 3 is split in three, each with its own spec, merged into `kits` locally; CI runs after 3c:

- **3a (this spec):** restricted process, permission declarations, approval of a project's own code.
- **3b:** `druck kit add/remove/install`, sources, lockfile with approved kit permissions, user-wide
  kits, Docker, LaTeX package cache, warning for installed kits in local renders.
- **3c:** `druck kit outdated/update/new/check/pack`.

3a adds no way to install kits. Kits with code exist in 3a only as test fixtures; approving a kit's
permissions is part of `kit add` in 3b.

## Goals

- Code components outside the bundled set run in a restricted Node process, one per owner (below).
- Code can use only what it declared: network, reading project files, writing project files,
  starting programs, named environment variables. The default is nothing.
- A project's declared permissions are approved once per user, per project folder and exact list.
- Output is identical to today's for every component that needs no permissions.
- Failures of restricted code (crash, endless loop, memory) end in an error naming the component,
  never in a hang.

## Non-goals

- Installing kits, the lockfile, approving kit permissions (3b).
- Approving a subset of a kit's or project's permissions: approval is all or nothing.
- Asking again when code changes while its permission list stays the same.
- Restricting bundled components (`base`, `consulting`, `examples`): they are trusted and run as today,
  including the current temp-file loader. Moving those temp files is deferred until after the kits
  release.
- Stopping deliberately malicious code. Node's permission model is not built for that (see Limits).

## Anti-goals

- Changed LaTeX output, metadata, parameters or required tokens for any existing component.
- Claude, or any other program without a terminal, approving permissions on the user's behalf.
- A noticeable slowdown for documents that use only bundled components (they start no process).

## Approaches considered

1. **One restricted Node process per owner, synchronous through a worker thread (chosen).** The
   prototype's design: the renderer stays synchronous, a worker thread owns the child process and
   the main thread waits on it. Each owner gets only its own permissions. About 50 ms start per
   process; 1,600 component calls cost about 80 ms instead of 15 ms. Proven on every bundled
   component with identical output.
2. **One shared restricted process for all external code.** Simpler, one start, but every owner gets
   the union of all permissions, which defeats per-kit approval.
3. **An asynchronous renderer talking to the processes directly.** Avoids the worker thread, but every
   `render` and `ctx` call in the core becomes async: a large refactor of working code with a high
   risk of changed output.

Rejected without a sketch: Node's `vm` module (not a security boundary) and native sandbox libraries
(a compiled dependency breaks `npm install -g` on some machines).

## Design

### Owners

An **owner** is a set of code components that share one process and one permission list:

| Owner | Code it contains | Permissions from | Approval |
|---|---|---|---|
| A kit that is not bundled | the kit's `components/` and its templates' `components/` | `package.json` → `druckform.permissions` | 3b (`kit add`); in 3a none needed |
| The project | the project's `components/` and its `templates/*/components/` | `druckform.yaml` → `permissions` | `druck approve`, once per user |
| `DRUCKFORM_TEMPLATES_DIR` | every template's `components/` below it | none can be declared | not needed |
| Bundled templates and kits | — | — | run in-process as today |

**An owner's folder** is the kit folder for a kit, the folder of `DRUCKFORM_TEMPLATES_DIR` for that
owner, and for the project its `components/` and `templates/` folders (not the whole project, so that
`readProject` means something). A component belongs to the owner whose template or project names
it; a `source:` or override path that resolves outside that owner's folder is an error (my call).

Code components are the files the loader treats as code today (`.ts`, `.js`, `.mjs`). YAML components
and templates contain no code and stay in-process.

A process is started the first time one of its owner's code components is loaded, and lives until
the `druck` command ends. Commands that load components (`render`, `lint`, `doctor`, `components`,
`templates`, `preview-component`) all use the restricted path.

### Permissions

Declared as a map. The same keys are used in a kit's `package.json` and in `druckform.yaml`:

```yaml
# druckform.yaml
permissions:
  network: true          # any host
  readProject: true      # read files below the project folder
  writeProject: true     # write files below the project folder
  programs: true         # start other programs; means the code can do anything the user can
  env: [EXCHANGE_API_KEY] # only these environment variables are passed
```

```json
{ "druckform": { "permissions": { "network": true, "env": ["EXCHANGE_API_KEY"] } } }
```

- Unknown keys, non-boolean flags and an `env` that is not a list of names are errors naming the file
  and key.
- `false`, an empty `env` and a missing key all mean "not granted".
- "Project folder" is the folder of the `druckform.yaml` that applies to the document; outside a
  project it is the document's folder. For the project owner it is always its own folder.

How each maps to the child process (Node permission model, `--permission`):

| Permission | Granted as |
|---|---|
| always | read access to the owner's own folder (code, `kit.yaml`, assets); nothing else |
| `network` | `--allow-net` (Node 26; on 22 and 24 the network is open anyway, see below) |
| `readProject` | `--allow-fs-read=<project folder>` |
| `writeProject` | `--allow-fs-write=<project folder>` |
| `programs` | `--allow-child-process` |
| `env` | the named variables, copied from druckform's environment; the child gets no others |
| `programs` (also) | `PATH` is passed, so programs can be started by name (my call) |

Workers, native addons and WASI stay blocked in every case. Paths are passed as real paths.

### Running code in the process

Following the prototype:

- The main process bundles each code component with esbuild, in memory, including zod and the parts
  of `@druckform/core` it uses. No file is written next to the component.
- While bundling, every file that resolves (after following symlinks) outside the **bundling limit**
  is an error naming the import. The limit is the kit folder for a kit, the project folder for the
  project (so shared helpers and the project's `node_modules` may be imported), and
  `DRUCKFORM_TEMPLATES_DIR` for that owner (my call).
- Bare imports: `zod` and `@druckform/core` are inlined as today. Node built-ins (`node:fs`, `fs`,
  ...) stay external and are guarded by the permission model at run time. Every other bare import is
  resolved normally and bundled when it lies inside the bundling limit; otherwise it is an error
  naming the package (my call). A kit therefore bundles its libraries itself or ships them inside
  its folder (overview).
- The bundle is sent to the child process, which evaluates it there. Kit code never runs in the main
  process.
- Loading returns what the main process needs today from `ComponentDef`: `meta` (with `form`
  defaulted), the JSON schema, required tokens (declared plus derived from the schema), `preamble`.
  The zod schema stays in the child; parameter validation (`schema.parse`) runs there before
  `render`.
- `render(params, children, ctx, element)` is a call to the child. `ctx` data (`style`,
  `frontmatter`, `frontmatterData`, `profile`, `includeDrafts`, `templateDir`, `refTypes`,
  `directiveContent`, `plainContext`) is sent with the call. `ctx` functions (`token`, `color`,
  `asset`, `resolveSection`, `label`, every `glossary` method) are calls back to the renderer, limited
  to exactly this list. `ctx.asset` keeps recording what LaTeX may read in Docker.
- The channel carries ids on every message, so a forged message cannot shift later answers, and
  keeps `undefined` distinct from `null` (the prototype's glossary bug). The component's console
  output goes to druckform's stderr and does not touch the channel.
- `ctx.permissions` (new, user's request) tells the component what it may use in this run:
  `{ network, readProject, writeProject, programs: boolean; env: string[] }`. It reflects what the
  process was actually started with, so it is all `false` and `[]` when a command runs code without
  permissions (`doctor`, `lint`, ...). On Node 22 and 24, `network` is `true` only when declared and
  granted, although the network is not blocked there. Bundled components get every flag `true` and
  `env: []`. A component can use it to print a placeholder instead of failing.
- Errors thrown by a component (including zod validation) arrive as errors with the same message as
  today.
- `doctor`'s compatibility check (`src/component/compat.ts`) uses zod schemas. For restricted
  components it runs its checks through calls to the child (for example a `parse` call) instead of
  holding the schema in the main process. How exactly is the builder's choice; the result must stay
  identical.

### Failures

| Failure | Result |
|---|---|
| A call takes longer than 30 s | the process is killed; error naming the component and "did not finish within 30 s" |
| The process uses more than 512 MB heap | killed by `--max-old-space-size=512`; error naming the component |
| The process exits or crashes | error naming the owner and the exit reason |
| Access to something not granted | Node's `ERR_ACCESS_DENIED` arrives as the component's error, plus a hint naming the missing permission and where to declare it |

The 30 s and 512 MB limits are my call. A killed process is not restarted within the same command. In `preview-component --watch`, every
reload stops the owner's process and starts a new one, so a killed process recovers on the next
change; changed permissions are checked again at that point (my call).

### Node versions

- Core and YAML-only use: Node 22.13 or later (`engines` becomes `>=22.13`).
- A kit with code needs Node 26. On older Node, loading it is an error naming the kit and the
  requirement. In 3a this applies to the test fixtures.
- A project's own code and `DRUCKFORM_TEMPLATES_DIR` code also run on Node 22 and 24, in the
  restricted process, but the network is not blocked there. The docs say so; no warning is printed.
- The Docker image moves to `node:26-trixie-slim` (both stages). CI keeps the existing jobs on 22 and
  adds the unit and integration tests on Node 26.

### Approving a project's permissions

- Only a project whose `permissions` grant something, and that has code components, needs approval.
- Approvals are stored in `~/.druckform/approvals.yaml`, keyed by the real path of the project
  folder, with the approved list.
- A list that grants nothing beyond what was approved needs no new approval (a smaller list keeps
  working). Anything new asks again for the whole list.
- **Only `render` and `preview-component` need approval** (user's decision). `components`,
  `templates`, `lint` and `doctor` run the project's code with no permissions at all, which needs no
  approval; a component that needs a permission for its output may then fail in `doctor`'s test
  render, and `doctor` says the project's permissions are not approved yet.
- When approval is missing in `render` or `preview-component`:
  - in a terminal (stdin and stdout are TTYs), the command shows the list and asks `y/N`; yes stores
    the approval and continues, no stops with an error;
  - otherwise the command stops with an error that names `druck approve` and the project folder.
- `druck approve` (top-level, searches `druckform.yaml` upwards from the current folder, `--dir` to
  name another) shows the permissions with one line of meaning each, and asks. It refuses to run
  without a terminal and says so; there is no `--yes`. This is how "the user approves, not Claude"
  holds: Claude's shell has no terminal.
- `programs` is shown with "can do anything you can".

### Docker

- The host checks the project's approval before relaying (and asks there if it can). The relay then
  mounts `~/.druckform/approvals.yaml` read-only at `/root/.druckform/approvals.yaml`; the project is
  already mounted at the same path, so the container finds the same approval. No flag bypasses the
  check.
- The relay passes every approved `env` name with `-e NAME`, so its value reaches the container; an
  unset variable stays unset (my call).
- Inside the image, Node 26 blocks the network for code that did not declare it.

## Limits, stated in the docs

- Node's permission model reliably blocks accidental and casual access; it does not stop
  deliberately malicious code that finds a bug in it.
- An approved permission gives more than its purpose: code with `network` can send the text it is
  rendering anywhere.
- `programs` means the code can do anything the user can.
- Signals to other processes of the user are not blocked.
- On Node 22 and 24, project code can use the network without declaring it.
- LaTeX produced by any code, and by YAML-only kits, is not covered; it is contained only in Docker.

## Testing

- Unit: `ctx.permissions` matches the granted list, and is empty under `doctor`.
- Unit: permission parsing (both files, every error), mapping to Node flags, approval storage and
  the "grows" rule, the channel (ids, `undefined`, forged messages).
- Integration (Node 26 job, and Node 22 where marked): every bundled TS component, loaded through the
  restricted path as if it were external, gives identical output to the in-process path on the e2e
  fixtures (the prototype's check, kept as a test).
- Integration: a fixture component trying to read outside its folder, write, start a program, read an
  undeclared env variable, and (Node 26) open a socket fails with the hint; with the permission
  declared, it works.
- Integration: endless loop and memory exhaustion end in the documented errors within the limit.
- Integration: an import resolving outside the owner's folder, including through a symlink, is
  rejected at bundling.
- Approval: without TTY the error names `druck approve`; `druck approve` refuses without TTY.
- Docker e2e: a project component without `network` cannot open a socket; with an approved
  `network` it can; the approval file is read in the container.

## Compatibility

- Project components that read files, use the network or environment variables today stop working
  until the project declares them and the user approves. The changeset says how.
- Project components that import npm packages from outside the project folder (for example a
  `node_modules` above it) stop working; the error names the package.
- Components in `DRUCKFORM_TEMPLATES_DIR` lose every permission; it is removed in step 4 anyway.
- Bundled components are unchanged.

## Left to the builder

- Message format of the channel, the worker-thread and `Atomics.wait` mechanics, how the bundle is
  evaluated in the child.
- How `compat.ts` reaches restricted schemas (see above), as long as results stay identical.
- Whether processes start lazily per owner or all at discovery, as long as an owner without code
  components starts none.
