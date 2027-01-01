# Kits step 3b: installing kits

**Date:** 2026-12-18
**Status:** Approved 2026-12-18
**Overview:** `2026-12-17-kits-overview.md` (sections "Projects and user-wide use", "Kit format and
sources", "Commands", "Permissions", "Version compatibility")
**Builds on:** `2026-12-18-kit-restricted-process-design.md` (3a: restricted process, approvals)

## Why

Until now, kits come only from druckform's own `kits/` folder. 3b lets people install kits from npm,
git, a `.tgz` file or a local folder, see what a kit's code may do, approve it once, and get exactly
the same kits on every machine of a team.

Step 3 is split: 3a (done) runs kit code restricted; **3b (this spec)** installs kits; 3c adds
`druck kit outdated/update/new/check/pack` and the LaTeX package cache. Each is merged into `kits`
locally; CI runs after 3c.

## Goals

- `druck kit add/remove/install/list` for projects and, with `-g` or outside a project, user-wide.
- Sources: npm (also private registries), git (tag or commit), `.tgz` file, local folder.
- A lockfile pins every installed kit to an exact version and checksum.
- Each user approves a kit's permissions once; asked again only when they grow.
- Kits ship their own libraries; a missing one is found at `add`, not at render.
- Version compatibility is checked at `add` and at every render.
- Docker renders see installed kits; local renders warn that kit LaTeX is not contained.

## Non-goals

- `kit outdated/update/new/check/pack` and the LaTeX package cache (3c). Until then a kit's LaTeX
  packages download at render time as today.
- Installing a kit's npm dependencies. Kits bundle them (decided, see Approaches).
- Kits depending on kits, search, signing (overview "Not included").
- Publishing `@druckform/consulting-kit` and removing old names (step 4).

## Anti-goals

- A repo, a lockfile or an agent granting a kit permissions without the user (no approval is ever
  read from a project file).
- Running any install script, or any code at `add` time.
- A cached kit changing after it was installed.
- A document triggering a download: a kit that is listed but not installed is an error naming
  `druck kit install`.

## Approaches considered

**Fetching (user chose 1):**
1. **Use the installed npm and git tools.** npm: `npm pack <name>@<range> --ignore-scripts` in a temp
   folder downloads only the kit's `.tgz`, with the user's `.npmrc` (private registries and logins
   work). git: a shallow clone at the tag or commit. druckform unpacks and checks the files itself.
2. druckform talks to the npm registry itself: no npm needed, but `.npmrc` auth and registry
   settings have to be re-implemented.
3. `npm install --ignore-scripts` into a hidden `node_modules`: brings npm's dependency handling,
   which kits do not need, and a second lockfile.

**A kit's own libraries (user chose A):**
- **A. The kit ships them; druckform checks at `add`.** npm/`.tgz` kits list them in `dependencies`
  and `bundleDependencies`, so `npm pack`/`publish` put them into the `.tgz`; git kits commit
  `node_modules` or ship pre-bundled components; folder kits use their `node_modules`. `add` bundles
  every code component once (3a's bundler, limit = kit folder) and fails naming a missing library.
- B. druckform runs `npm install --omit=dev --ignore-scripts` at `add`: easier for authors, but the
  lockfile would not cover the dependency tree, and every dependency becomes implicitly trusted.

**Whose approval counts (user chose per user):** each user approves a kit once, stored in their user
folder, asked again only when the permissions grow. The overview's "approval stored in the lockfile"
was rejected: a cloned repo, or an agent writing the lockfile, could then grant a kit any
permission without the user, which 3a's anti-goal forbids.

**Folder kits (user chose in place):** a kit added from a folder is read from that folder at every
render, not copied, so a kit author sees each change at once. It is approved by real path and
permission list, like a project.

## Design

### Declaring kits

`druckform.yaml` gets `kits:`, a map from kit name to source:

```yaml
kits:
  "@acme/druckform-kit": "^1.2.0"                         # npm, a semver range or exact version
  "@acme/letters-kit": "git+https://git.acme.dev/letters.git#v2.0.1"   # git: tag, branch or full commit
  "druckform-legal-kit": "file:./vendor/legal-kit-1.0.0.tgz"          # packed file
  "@me/draft-kit": "file:../draft-kit"                     # folder, used in place
  "@acme/brand-kit": { source: "^3.0.0", alias: brand }   # with a short name for `use:`
```

- Paths in `file:` are relative to `druckform.yaml`. A `file:` path ending in `.tgz` is a packed file,
  any other is a folder.
- The key must equal the `name` in the kit's `package.json`; a mismatch is an error at `add` and
  `install`.
- `alias` gives a short name usable in `use:` and `template:` (overview: short names only for official
  kits and project aliases). An alias may not equal another kit's short name or alias.
- User-wide kits are declared the same way in `~/.druckform/kits.yaml` (key `kits:`).
- A git ref is a tag or branch (short, or `refs/tags/…`/`refs/heads/…`) or a full 40-character
  commit. Other refs (`refs/pull/…`, `refs/merge-requests/…`) are refused: hosts serve fork commits
  there under the parent's URL.

A project must list every kit its documents use; outside a project the user-wide list applies
(overview). A kit that is installed in the cache but not listed is not visible.

### Lockfile

`druckform.lock` (YAML, next to `druckform.yaml`; user-wide `~/.druckform/kits.lock`), written by
`add`, `remove` and `install`, meant to be committed:

```yaml
lockfileVersion: 1
kits:
  "@acme/druckform-kit":
    version: 1.2.3
    resolved: "npm:@acme/druckform-kit@1.2.3"
    registry: "https://registry.npmjs.org/"   # where it came from; a change shows in diffs
    integrity: "sha512-..."           # of the .tgz, as npm reports it
    permissions: { network: true }    # what this version declares (for review in diffs)
  "@acme/letters-kit":
    version: 2.0.1
    resolved: "git+https://git.acme.dev/letters.git#<full commit sha>"
    integrity: "sha512-..."           # of druckform's own tar of the checked-out tree
    permissions: {}
  "@me/draft-kit":
    resolved: "file:../draft-kit"     # folder: no version pin, no integrity
    permissions: {}
```

- The lockfile never holds approvals.
- `install` fetches exactly `resolved` and refuses a checksum mismatch.
- git entries are checked against the declared ref first: for a tag, the locked commit must be the
  commit the tag names now, else `install` stops naming both commits (`druck kit add` again if the
  tag moved on purpose); for a branch, `install` fetches the branch's current head and updates the
  entry; a raw commit is fetched as is.
- A `kits:` entry whose source no longer matches the locked entry (a changed range that excludes the
  locked version, another git ref, another path) is re-resolved by `install` and the lockfile updated.

### The cache

- Installed kits are unpacked into
  `~/.druckform/kits/<name>/<version>-<first 12 hex of the checksum>-<first 32 hex of sha256(origin)>/`,
  then made read-only. Several projects share them; nothing writes there after unpacking. The folder
  holds `.druckform-origin` with the exact origin, compared at load and covered by the digest, so a
  kit stored for one origin never loads as one from another.
- Unpacking rejects hard links, device files, absolute paths, paths leading outside the target, any
  entry outside the npm `package/` prefix for npm tarballs, and symlinks whose target lies outside the
  kit (prototype finding 2). Symlinks that stay inside the kit are kept (npm, pnpm and git put them in
  `node_modules`); `node_modules/.bin` is skipped entirely. (My call, after the builder check.)
- A cache folder whose contents no longer match the lockfile checksum is not used; `install`
  re-fetches it. (The quick check at render compares sizes and the origin against the stored digest
  file; `install` re-hashes every file.)
- `kit remove` takes a kit out of `kits:` and the lockfile; the cache folder stays (other projects
  may use it).
- Folder kits are not copied. At `add` and at every load, a symlink inside a folder kit that points
  outside the kit is an error; links inside the kit are fine (same rule as unpacking).

### Commands

| Command | Does |
|---|---|
| `druck kit add <spec> [-g]` | Resolves and fetches the kit, checks it (format, name, versions, libraries, symlinks), writes `kits:` and the lockfile, then asks for approval (below). Outside a project it is user-wide and says so; `-g` makes it user-wide inside a project. `<spec>` is any source form above; a bare name means npm with `^<latest>`. `--alias <name>` sets `alias`. |
| `druck kit remove <name> [-g]` | Removes from `kits:` and the lockfile. |
| `druck kit install [-g]` | Makes the cache match the lockfile (fetching what is missing), then shows every kit whose permissions are not yet approved and asks (below). Without a lockfile it resolves `kits:` and writes one. |
| `druck kit list [--json]` | As today, plus for each kit: source, version, where it is cached, permissions and whether they are approved. |
| `druck approve` | As in 3a, plus every kit of the project (or user-wide list outside a project) whose permissions are not covered by an approval. |

- npm sources need `npm` (ships with Node); git sources need `git`. A missing tool is an error naming
  it.
- From the project's `.npmrc` only `registry` and `@<scope>:registry` are read (literally; a value
  with `${…}` is refused); otherwise the user's npm config gives the registry. npm runs in an empty
  temp folder with the registry passed on the command line, so no other project setting (cache,
  offline, proxy, TLS) applies; auth tokens belong in the user's `~/.npmrc`. The registry URL is
  recorded in the lockfile and is the kit's origin for approval. `install` fetches from the
  recorded registry.
- git kits are fetched with a shallow clone and `git archive --format=tar` of the resolved commit;
  the checksum covers the uncompressed tar (reproducible across git versions, no line-ending
  conversion).
- `add` and `install` never run code from the kit: checks read files and bundle with esbuild, the
  bundle is not evaluated.

### Approving kits

Extends 3a's `~/.druckform/approvals.yaml` with a `kits:` map. **An approval is tied to the kit's
name and origin** (user's decision, after the builder check found that a name-only key lets a repo
point an approved name at a fork):

| Source | Origin |
|---|---|
| npm | the registry URL the kit was fetched from |
| git | the repository URL, without the ref; for a raw commit `git+<url>#<sha>` (approved per commit) |
| `.tgz` | the real path of the file |
| folder | the real path of the folder |

- Key = `<name> <origin>`; value = the approved permission list.
- A new origin (another registry, a fork, another file) asks again; a new version from the same
  origin asks only when its permissions grow.
- A kit's permissions are covered when the requested list grants nothing beyond the stored one
  (3a's `covers`). An update asking for more is not covered.

When the check happens (same rule as 3a):
- `render` and `preview-component` need approval for every kit whose code they load with granted
  permissions. In a terminal they ask (`y/N`); without one they stop with an error naming
  `druck approve`. The sandbox itself refuses to start a kit's process with granted permissions that
  are not approved (as 3a does for projects).
- `lint`, `doctor`, `components` run kit code with no permissions and need no approval.
- `kit add` and `kit install` ask right away in a terminal; without one they finish installing and
  print that `druck approve` is needed. So Claude can add a kit through the skill and the user
  approves afterwards.
- A kit that grants nothing, or has no code components, needs no approval.

### Kit libraries

- A kit's code components may import libraries that lie inside the kit folder (its `node_modules`),
  which 3a's bundler includes. `add` and `install` bundle every code component of the kit once; a
  library that cannot be found inside the kit fails with:
  `Kit '<name>': <component file> imports '<package>', which is not in the kit. Add it to "dependencies" and "bundleDependencies" in the kit's package.json, then pack or publish the kit again.`
- The docs (`docs/extending-druckform.md`) show how to ship libraries for npm/`.tgz` kits
  (`bundleDependencies`) and for git kits (commit `node_modules`, or pre-bundle components).

### Versions

- A kit declares the druckform versions it supports in `package.json`:
  `"druckform": { "versions": ["0.8", "0.9"] }` (major.minor strings).
- Checked at `add`, `install` and every render, with the overview's table:

| druckform | Minor not listed, major listed | Major not listed |
|---|---|---|
| below 1.0 | error | error |
| 1.0 and later | warning | error |

- A kit without `druckform.versions` is an error at `add` naming the field. (Bundled kits declare it
  too.)
- Node: kits with code need Node 26 (3a); `add` warns on older Node, render errors (3a).

### Loading installed kits

- The catalog loads bundled kits plus the kits listed in the project's lockfile (or the user-wide
  lockfile outside a project), from their cache folders, or the folder for folder kits.
- A listed kit that is not in the cache, or whose lockfile entry is missing, is an error naming
  `druck kit install`. A document never triggers a download.
- An installed kit with the same name as a bundled kit wins, with a note in `kit list` and a warning
  finding in renders that use it.
- 3a's owner rules apply unchanged: an installed kit is a `kit` owner, never trusted. Installed kits
  never live below druckform's own `kits/` folder.

### Docker

- Inside the container the home folder is `/root`, so the relay tells the container where the host's
  cache and user-wide files are (an environment variable such as `DRUCKFORM_HOME`, read by druckform
  wherever it looks for `~/.druckform`; my call).

- The relay mounts the cache folder of every kit the project lists, and every folder kit, read-only
  at the same path, and passes `~/.druckform/kits.yaml`/`kits.lock` read-only when the user-wide list
  applies.
- Approved `env` names of the kits a render uses are passed like the project's (3a).
- The host checks kit approvals before relaying, as for projects.

### Local warning

A local (non-Docker) render that loads any kit that is not bundled adds one warning finding:
`The kit '<name>' is installed from outside druckform. Its LaTeX is not contained when rendering locally; render with --engine docker to contain it.`
One warning per render, naming every such kit.

## Limits, stated in the docs

- Approving a kit trusts its author with what the permissions allow (3a's limits apply).
- Rendering an untrusted repo locally is unsafe even without kits: its LaTeX can read and write files.
  Use Docker.
- Folder kits are not pinned: what is in the folder at render time runs.
- git integrity covers the checked-out tree, not the repository history.

## Testing

- Unit: `kits:` parsing (all source forms, alias rules, errors), lockfile read/write, unpack safety
  (symlink, hard link, `..`, absolute path, outside `package/`), cache paths, approvals for kits
  (`covers`, folder keys), version table.
- Integration with a local npm registry substitute: `.tgz` files and folder kits need no network;
  npm and git paths are tested with a `file:` git repo created in the test and an `npm pack` of a
  local folder spec (`npm pack <folder>` behaves like a registry fetch for druckform's purposes).
  Real registry access is not used in tests.
- Integration: `add` → lockfile and cache; `install` on a fresh home reproduces the cache and
  checksums; checksum mismatch refused; missing library fails `add` with the message; render
  without approval stops (no terminal) and works after `approve`; `lint` runs kit code without
  permissions; local warning present for an installed kit, absent for bundled.
- Docker e2e: a project with an installed `.tgz` kit renders in Docker after approval; the kit's
  code is denied what it did not declare.

## Compatibility

- New keys in `druckform.yaml` (`kits:`) and new files (`druckform.lock`, `~/.druckform/kits.yaml`,
  `~/.druckform/kits.lock`, `~/.druckform/kits/`).
- Bundled kits must declare `druckform.versions` (the bundled `consulting` kit gets the current
  major.minor; the release process keeps it current).
- 3a's `storeApproval` rewrites `approvals.yaml` with `projects:` only; it must keep the new `kits:`
  map (and any other top-level key).
- `approvals.yaml` gains a `kits:` map; 3a's `projects:` map is unchanged.

## Left to the builder

- Module layout of fetching, unpacking, lockfile and cache.
- The tar library: a maintained one with entry filtering (e.g. `tar`), added as a dependency, or
  the system `tar` with a listing check first — whichever keeps the unpack checks above exact.
- How `kit list` lays out its text output.
