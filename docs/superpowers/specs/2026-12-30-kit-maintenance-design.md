# Kits step 3c: updates, author tools and LaTeX packages

Part of the kits feature (`2026-12-17-kits-overview.md`). Builds on 3a (restricted process,
`2026-12-18-kit-restricted-process-design.md`) and 3b (installing,
`2026-12-18-kit-install-design.md`). Goes to branch `kits`, released together with steps 2–4.

## Intent

3b lets people install kits. 3c covers what comes after:

- **Keeping kits current:** see which installed kits have newer versions and move to them, never
  automatically.
- **Making kits:** a kit author gets a starting folder, a check that tells them what users would
  see, and a package that brings its own libraries.
- **Shipping a kit inside a skill:** a skill carries the kit as a `.tgz` and makes sure the user has
  that exact version installed.
- **Faster LaTeX renders (user's reason):** a kit's LaTeX packages are downloaded once, not on every
  Docker render. A package nobody listed must still download during the render.

## Goals

- `druck kit outdated` and `druck kit update`.
- `druck kit new`, `druck kit check`, `druck kit pack`, with a `--skill` variant for skill-shipped
  kits.
- Kits list their LaTeX packages. `kit add` / `install` / `update` build a local Docker image with
  those packages and warm the local Tectonic cache with them.
- `druck kit prune` to remove what no lockfile refers to any more.
- `kit add` of a `.tgz` that is already installed is a fast no-op, so a skill can run it before every
  render.

## Non-goals

- Company plugins and `kit new --plugin` (step 4).
- Automatic updates of any kind.
- Changing the approval rule. An approval stays tied to name and origin; a `.tgz` or folder at a new
  path asks again, also when only a plugin's version folder changed (user's decision, 2026-12-30).
- Fonts or other non-LaTeX assets in the derived image.
- Version ranges on a project's reference to a user-wide kit (see "Projects referencing user-wide
  kits"); the version is whatever the user has installed.
- A shared LaTeX cache on the host that Docker renders write to or read from.

## Anti-goals

- A render that can change what later renders use. The containment spec's rule
  (`2026-12-18-latex-containment-design.md`, "the package cache lives in the container and
  disappears with it") still holds.
- A render that suddenly takes minutes because it builds an image first.
- Running kit code, or anything a kit wrote, while building the image.
- A forgotten LaTeX package failing a render.

## Constraints

- All 3a/3b rules stay: install scripts never run, caches are read-only, the lockfile stores no
  approvals, the user-wide list is `<home>/kits.yaml` with `<home>/kits.lock`, `-g/--global` selects
  it, and outside a project `add` is user-wide and says so.
- npm is still reached only as 3b does it (`npm view`, `npm pack --ignore-scripts`, run from an
  empty temp folder with explicit registries).
- Docker is optional. Without Docker, everything except the derived image works, and druckform says
  what was skipped.
- Tests never touch the real `~/.druckform`, the real Tectonic cache or real Docker images; Docker
  and Tectonic are reached through injectable runners, as in 3b.

## Approaches (LaTeX packages)

1. **A derived Docker image per package set (picked by the user).** Built on top of the druckform
   image at `kit add` / `install` / `update`; it compiles a generated document that loads the listed
   packages. Renders get them through Docker's copy-on-write layers: no copy, nothing persists, a
   missing package still downloads into the container's own layer. Costs a build when kits change,
   Docker at that moment, and disk space per package set.
2. **Copy a read-only shared cache into the container at every render.** Simple, but every render
   pays for the copy, and copying from a mounted folder is slow on macOS. Could cost more than it
   saves.
3. **An overlay filesystem inside the container.** Needs extra container privileges, which weakens
   the containment built in step 2. Ruled out.

## Design

### Projects referencing user-wide kits

User's decision (2026-12-30, after the builder check): a project can name a kit and leave where it
comes from to each user. This is what lets a skill-shipped kit, installed user-wide, work inside a
project without writing a machine-specific path into `druckform.yaml`.

```yaml
kits:
  "@acme/druckform-kit": user                          # taken from each user's user-wide list
  "@acme/brand-kit": { source: user, alias: brand }
```

- `user` is a new source form, allowed only in a project's list (an error in `kits.yaml`).
- The project's lockfile records the entry as `source: user` with nothing pinned: no version, no
  integrity, no permissions. `kit install` in the project does not fetch it.
- At load (catalog, render, preview, approve, doctor, `kit list`), the kit is resolved from the
  user-wide list and its lockfile and loaded exactly as a user-wide kit: its cache folder or folder
  kit, its origin, its version check, its warnings.
- Not in the user-wide list, or not installed there: the render stops with `The project uses
  '<name>' from your own kits, but it is not installed. Install it with druck kit add -g <source>,
  or through the skill that provides it.` `kit list` and `doctor` show the same as a note.
- Approvals are unchanged: the kit is approved under its user-wide origin, so one approval covers
  every project that references it.
- The Docker relay mounts the user-wide `kits.yaml`, `kits.lock` and the kit's folder read-only, as
  3b already does for user-wide renders.
- `druck kit add user:<name>` writes the reference into the project's list (with `--alias`). It
  checks that the user-wide list has the kit and fails with the message above otherwise. `-g` with
  `user:` is an error.
- `kit outdated` and `kit update` in the project show such kits as `user-wide` and skip them; run
  them with `-g`.
- The skill flow: SKILL.md runs `druck kit add -g file:<skill>/kit.tgz`, then, inside a project
  whose list does not name the kit yet, `druck kit add user:<name>`.

### Listing LaTeX packages

The kit's `package.json`, in its `druckform` section next to `permissions` and `versions`:

```json
"druckform": {
  "versions": ["0.8"],
  "permissions": [],
  "latex": ["tikz", "pgfplots"]
}
```

- Plain package names only: `^[A-Za-z0-9][A-Za-z0-9-]*$`. Anything else is an error at `add` and
  `check`, naming the entry. This keeps the generated document free of anything but `\usepackage`
  lines.
- `KitEntry` gets `latex: string[]` (empty when not declared).
- Bundled kits may use it too. The consulting kit lists nothing new unless it needs packages the
  druckform image does not already warm.

### The derived image

**Package set.** The union of `latex` of every kit `installedKits` returns for the place the command
runs: inside a project the project's kits (with `user` references resolved), outside a project the
user-wide kits. `kit add -g` inside a project prepares the user-wide set, and the project's set too
when the project references the kit. Sorted, without duplicates, without the
packages the druckform image already warms. An empty set means no derived image.

**Name.** `druckform-latex:<16 hex>`, where the hex is a sha256 over the base image's ID and the
sorted package set. Labels on the image: `org.druckform.base=<base image reference>`,
`org.druckform.packages=<comma list>`. The base is what the relay would run: `DRUCK_DOCKER_IMAGE`
when set, otherwise `ghcr.io/druckform/druckform:<version>`. Projects with the same base and set
share an image. A new druckform version gives a new base ID and thus a new name.

**Build.** At the end of `kit add`, `kit install` and `kit update` (also with `-g`):

- `docker build` from a temp folder holding a generated `warm.tex` (`\documentclass{article}`, one
  `\usepackage{<name>}` per package, an empty document body) and a Dockerfile:
  `FROM <base>`, copy `warm.tex`, run `tectonic --untrusted warm.tex`, delete the outputs.
  `DRUCK_DOCKER_PLATFORM` is passed as `--platform` when set.
- Skipped when the image already exists (`docker image inspect`).
- The base image must already be on the machine; `add` never pulls it. Without it, one line says the
  packages will be prepared after the first Docker render, and the next `add`/`install` builds.
  *(builder check; my call)*
- If the combined document fails, druckform warms each package on its own and reports every
  package that fails to load as a warning naming the kit and package; the image is built from the
  ones that load. A failing package never fails the `add`.
- Docker missing or not running: one line, `Docker is not available, so the LaTeX packages of
  '<kit>' were not prepared for Docker renders. Run druck kit install when Docker runs.` and exit 0.
- No kit file goes into the build context. Only druckform's generated files do.

**Render.** When the engine relays to Docker and the package set is not empty:

- The relay computes the name. If the image exists it runs that image instead of the base; mounts,
  env and arguments stay as 3b defines them.
- If it does not exist, the relay runs the base image and prints one note: `The LaTeX packages of
  your kits are not prepared for Docker; this render downloads them. Run druck kit install to
  prepare them.` The render is never delayed by a build.
- A package nobody listed downloads into the container and disappears with it, as today.

**Local warm-up.** At the same three moments, when a local `tectonic` is found, druckform compiles the
same `warm.tex` locally with `--untrusted` in a temp folder, using Tectonic's normal cache
(`tectonicCacheDir`). Failures are warnings. No Tectonic: nothing happens, no message.

**Doctor.** When the current project's package set is not empty and Docker is available but the
derived image is missing, `doctor` adds a note pointing at `druck kit install`.

### `druck kit outdated`

`druck kit outdated [-g] [--json]` lists the kits of the project's list (or the user-wide list):

| Source | Columns |
|---|---|
| npm | name, locked version, wanted (newest satisfying the declared range), latest |
| git tag | name, locked tag, newer tags (tags that read as semver above the locked one) |
| git branch | name, locked commit (short), branch head (short), "moved" when they differ |
| git raw commit, `file:` | listed as "pinned", nothing fetched |

- npm reads versions with `npm view <name> versions dist-tags --json`, exactly as 3b reaches npm.
- git uses `git ls-remote` with 3b's hardening (`protocol.ext.allow=never`, BatchMode ssh only when
  the user set none).
- A source that cannot be reached is shown as `unreachable: <reason>` for that kit; the others still
  print.
- Exit code 0 when the listing worked, whether or not something is outdated. `--json` prints one
  object per kit with the same fields.

### `druck kit update`

`druck kit update [name] [-g]`, all kits when no name is given:

- npm: moves to the newest version satisfying the declared range. A new major outside the range is
  not taken; `outdated` shows it and `druck kit add <name>@<range>` takes it.
- git branch: moves to the current head. git tag and raw commit: unchanged, with a line saying to
  run `druck kit add git+<url>#<new ref>`.
- `file:` kits: unchanged (a folder is used in place; a `.tgz` is updated by adding the new file).
- Each moved kit goes through 3b's full acquire, check, verify and store, then the lockfile is
  written once. If any kit fails, nothing is written and the message names that kit.
- Prints `Updated '<name>' 1.2.0 → 1.3.0.` per kit, or `All kits are up to date.`
- Then the derived image and local warm-up (above), then 3b's approval step: in a terminal it asks
  right away for kits whose permissions grew; without one it prints the `druck approve` line and
  renders refuse until approved.

### `kit add` of an installed `.tgz`

So a skill can run `druck kit add -g file:<skill>/kit.tgz` before each render:

- If the list already has this kit with the same source (same real path) and the lockfile's
  integrity equals the file's checksum, and the cache folder passes the quick check, `add` writes
  nothing, prints `'<name>' <version> is already installed.` and returns 0. The approval step still
  runs (it asks only when something is unapproved).
- If the file differs, `add` replaces the entry as today. When the version goes down it prints
  `Replaced '<name>' 1.3.0 with 1.2.0.`; when it goes up, `Updated '<name>' 1.2.0 → 1.3.0.`
- A new path is a new origin and asks for approval (unchanged rule).
- The same no-op applies to npm and git specs whose resolved version and integrity match the lock,
  but the fast path matters for `.tgz` because the skill calls it every time.
- The no-op path still makes sure the derived image exists when Docker and the base image are
  there, and builds it when missing. That way a skill that first ran without Docker gets the image
  later. The build then happens once, in `add`, never inside a render. *(builder check; my call)*

### `druck kit new`

`druck kit new <name> [--dir <folder>] [--skill]`:

- `<name>` is a package name (`@acme/druckform-kit`, `druckform-legal-kit`), checked like 3b checks
  names. The folder defaults to the name without scope in the current folder; an existing non-empty
  folder is an error.
- Creates:
  - `package.json`: `name`, `version: "0.1.0"`, `files` covering the kit's folders, and a
    `druckform` section with `versions: ["<current major.minor>"]`, `permissions: []`, `latex: []`;
  - `kit.yaml` with an empty `components:` map and a comment on what it holds;
  - one template and one TypeScript component, made with the same scaffolding as
    `druck new template` / `druck new component`;
  - `example.md` using that template and component;
  - `README.md`: how to try it (`druck kit add file:.` in a test project), check it and pack it.
- `--skill` puts the kit under `<folder>/kit/` and adds `<folder>/skill/SKILL.md`. The SKILL.md
  tells Claude to run `druck kit add -g file:<this skill's base directory>/kit.tgz` before rendering,
  inside a project also `druck kit add user:<name>` when the project does not list the kit, and then
  render with `use: <name>` or `template: <name>/<template>`. `kit pack --skill` fills in
  `kit.tgz`.
- Prints the created files; `--json` prints `{ "created": [...] }` like `druck new`.

### `druck kit check`

`druck kit check [folder]` (default: the current folder):

1. The checks `kit add` runs: name, version table, `latex` names, links that leave the kit, code
   components bundle with only libraries inside the kit (3b's verbatim missing-library message).
2. If `example.md` exists, it is rendered to a temp folder as a user would render it: the kit is
   loaded as a folder kit with its declared permissions, granted for this run without an approval
   prompt (the author is checking their own kit). This works through a temporary project and a
   temporary druckform home whose `approvals.yaml` approves exactly the declared permissions for the
   kit's folder origin; both are removed afterwards. No flag or variable that skips approvals is
   added, so local and Docker renders work the same way. *(builder check; my call)* A component using a permission it did not declare
   fails with the same denial users get. The engine is chosen as for `render` (local, else Docker);
   with neither available the render is skipped with a line saying so.
3. LaTeX packages the kit's components put into the preamble (`\usepackage` / `\RequirePackage`
   names in the composed document's preamble that come from the kit's components), minus the kit's
   `latex` list and the packages the druckform image warms, are reported as warnings:
   `Component '<x>' loads LaTeX package '<p>', which the kit does not list in druckform.latex.`

- Errors and warnings print one per line, naming the file or component. Exit code 1 on any error,
  0 otherwise (warnings do not fail), so it can run in a kit's CI. `--json` prints
  `{ "errors": [...], "warnings": [...] }`.

### `druck kit pack`

`druck kit pack [folder] [--out <file>] [--skill <skill folder>]`:

- Runs `check` first and stops on errors.
- Builds a `.tgz` laid out like an npm tarball (`package/` prefix) with the files npm would publish
  plus the kit's production dependencies under `package/node_modules`, as npm's
  `bundleDependencies` does. Development dependencies are left out. No code is rewritten.
- The packed `package.json` gets `bundleDependencies` listing every production dependency, so
  `npm publish <file>.tgz` publishes exactly what was checked. The docs tell authors to publish the
  packed file, not the folder. `check` warns when a production dependency is not in the folder's
  `bundleDependencies` (`publish with druck kit pack, or add it to bundleDependencies`).
  *(builder check; my call)*
- The dependencies must be installed in the kit folder; if one is missing, pack fails naming it and
  saying to run the package manager's install.
- Output: `--out <file>`, else `<folder>/<name-without-scope>-<version>.tgz`; `--skill <dir>` writes
  `<dir>/kit.tgz`. `--out` and `--skill` together are an error.
- After writing, pack unpacks the result into a temp folder and runs 3b's unpack validation and the
  add-time checks on it, so a packed kit is one `kit add` accepts. If that fails, the file is removed
  and the error printed.
- Prints the path, size and file count.

### `druck kit prune`

- **Known lockfiles.** `add`, `install` and `update` record the absolute path of the lockfile they
  wrote in `<home>/lockfiles.yaml` (the user-wide `kits.lock` always counts).
- `druck kit prune [--dry-run]` reads every recorded lockfile that still exists (missing ones are
  dropped from the record), and removes:
  - cache folders under `<home>/kits/` that none of them refers to;
  - `druckform-latex:*` images whose name matches none of their package sets for the current base,
    and all whose base label differs from the current base.
- Prints what it removed (or would remove), with the disk space freed when Docker reports it.
- Folder kits and `.tgz` files are never touched.

### CLI and docs

- New subcommands under `druck kit`: `outdated`, `update`, `new`, `check`, `pack`, `prune`, with
  `-g/--global` where a list is involved.
- README, `docs/extending-druckform.md` (author workflow, skill shipping, `druckform.latex`) and
  `docs/authoring.md` updated; a minor changeset.

## Left to the builder

- Module layout (suggested: `kit/install/update.ts`, `kit/author/{new,check,pack}.ts`,
  `kit/latex-image.ts`, `kit/prune.ts`).
- Where druckform keeps the list of packages its image warms, kept in sync with
  `docker/tectonic-prewarm.tex` (a generated list or a test that compares both).
- How `pack` collects the production dependency tree (npm's own `bundleDependencies` through
  `npm pack --ignore-scripts` on a staged copy, or a walk of `node_modules`), as long as the result
  passes the re-check and works with npm- and pnpm-installed folders, or fails with a clear message.
- Table formatting of `outdated`.
- Test layout. Docker builds are covered with an injected runner; the Docker e2e gets one check that a
  kit with `latex` produces a derived image and a render uses it.
