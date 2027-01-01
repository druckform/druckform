# Kits step 4: consulting kit on its own, company plugins, old names removed

**Status:** Draft 2026-12-31. Last step of the kits feature
(`docs/superpowers/specs/2026-12-17-kits-overview.md`). Built on a branch, merged into `kits`, then
`kits` is released as one release.

## Intent

druckform becomes a general Markdown-to-PDF tool whose domain content comes from kits. After this
step it ships no domain kit: the consulting kit lives in its own repo and is installed like any
other kit. Companies get a ready-made way to hand their kit to non-technical users as a Claude
plugin, without npm or git logins. The names from before kits disappear.

The consulting kit also becomes the reference kit: druckform's tests install it at a pinned
version, so every druckform change is checked against a real outside kit.

## Goals

- `@druckform/consulting-kit` lives in a new repo, `druckform/consulting-kit`, and is released to
  npm from there. It keeps its code component (`finding.ts`).
- druckform pins it as an exact dev dependency and tests against it. Dependabot bumps the pin.
- `druck kit new --plugin` creates a company plugin; `druck kit pack --plugin <dir>` fills it.
- `template: consulting`, the bundled-kit mechanism and `DRUCKFORM_TEMPLATES_DIR` are removed.
- A `.tgz` kit keeps working after the file it was added from disappears, and an unchanged `.tgz`
  is recognised by its content, wherever it lies.
- Skills and docs describe kits as the way to get domain components.

## Non-goals

- Rendering in claude.ai chat. Probed 2026-12-31: the sandbox blocks the hosts Tectonic downloads
  its LaTeX packages from. Tracked in `docs/superpowers/follow-ups.md`.
- Code that tells users how to move from `template: consulting` to the kit. druckform is alpha;
  a changelog entry is enough. `template: consulting` simply becomes an unknown template.
- A list of known outside kits inside druckform (for hints like "`finding` is part of …").
- A marketplace or search for kits.

## Anti-goals

- A druckform test run that needs the network beyond `pnpm install`.
- Any weakening of 3a–3c's rules: approvals tied to name and origin, install scripts never run,
  read-only caches, nothing a render does changes what later renders use, Claude never approves on
  the user's behalf.
- A domain kit bundled in druckform again.

## Constraints

- Node `>=22.13`. Code components run locally only on Node 26+, else through Docker (unchanged).
- Creating the GitHub repo, adding its `NPM_TOKEN` secret and the first npm publish are the user's
  actions. Everything else is prepared locally.
- No client context in the repo, specs, commits or docs.

## Approaches (decided in conversation)

- **Where the consulting kit lives:** a new repo (chosen) vs. a second package in this monorepo.
  The new repo exercises exactly the path a company kit takes (`kit new`, `check`, `pack`, publish)
  and keeps druckform free of domain kits; the monorepo would be cheaper but prove less.
- **The kit's code:** keep `finding.ts` (chosen) vs. rewrite it as YAML so it runs on any Node.
  Code components are a deliberate feature; rewriting the reference kit to avoid them would signal
  the opposite. The Node 26 / Docker rule is documented instead.
- **How tests get the kit:** the real published kit at an exact version, bumped over time (chosen)
  vs. a copy as a test fixture. A copy can't tell whether a druckform change breaks the real kit.
- **The `.tgz` cache:** a copy of every added `.tgz` under its checksum, used as a fallback, while
  the list file keeps the path as written (chosen) vs. writing the copy's path into the list file.
  The latter would break project files shared through git, hide where a kit came from, and turn
  every new kit version into a new origin that asks for approval again.

## Design

### 1. The consulting kit repo

Prepared locally in `~/Documents/customers/private/druckform-consulting-kit` (my call; next to
the druckform checkout), as a git repo whose history is `packages/druckform/kits/consulting`'s
history (`git subtree split`, my call), so blame survives the move.

Contents:

- `package.json`: `name: @druckform/consulting-kit`, `version: 1.0.0`, `license: MIT`,
  `druckform.versions: ["0.7", "0.8"]` (see "Versions" below), `druckform.permissions: {}`, a `files` list, `repository`.
- `kit.yaml` and `components/` unchanged from today's bundled kit.
- `example.md` that uses every component (from today's `meta.example`/`example` snippets), so
  `druck kit check` renders all of them.
- `README.md`: what the kit adds, how to install it (`druck kit add @druckform/consulting-kit`,
  `-g` for all documents, or `git+https://github.com/druckform/consulting-kit#v1.0.0`), the
  component examples (moved from druckform's examples gallery), and that `finding` is code: locally
  Node 26+, otherwise `--engine docker`.
- `LICENSE` (MIT), `CHANGELOG.md`.
- `.github/workflows/ci.yml`: on push and PR, run `druck kit check` and `druck kit pack` once per
  druckform minor the kit lists, so every listed minor is tested. A minor is taken from npm
  (`@druckform/core@0.N`) when it is published there and can install kits; otherwise from a build of
  druckform's development branch (`kits` until the release, then `main`). For 1.0.0 that means: 0.7 →
  the `kits` branch build (the published 0.7.0 cannot install kits); 0.8 → npm once released, until
  then also the `kits` build.

**Versions (user's decision).** The kit lists the current and the next druckform minor, and its CI
tests both. That lets druckform pin a kit before its own version moves: the `kits` branch still
reports 0.7.0 until the release turns it into 0.8.0. The published 0.7.0 cannot install kits, so
listing 0.7 claims nothing untested.
- `.github/workflows/release.yml`: on a `v*` tag, `druck kit pack --out kit.tgz`, then
  `npm publish kit.tgz --access public` with `NPM_TOKEN`.

The user creates `druckform/consulting-kit` on GitHub, pushes, adds `NPM_TOKEN`, and tags `v1.0.0`.

### 2. druckform without bundled kits

Removed:

- `packages/druckform/kits/` and `"kits"` in the package's `files`.
- `BUNDLED_KITS_DIR` and the idea of a bundled kit: the catalog loads kits only from project and
  user-wide lists. `kit list` no longer reports a source "bundled". `kit check` no longer resolves
  bundled kits.
- `templates/consulting` (the deprecated stub) and `legacyUse` with `src/kit/legacy.ts` and every
  use of it (resolver, doctor, resolve-document, SDK types).
- The examples gallery (`docs/examples-gallery.md` and its test) covers druckform's own templates
  only; the consulting section moves to the kit's README.

Kept: bundled **templates** (`base`, `examples`, `report`) and their trusted, in-process
components.

### 3. Testing against the real kit

- `packages/druckform/package.json` gets `"@druckform/consulting-kit": "1.0.0"` in
  `devDependencies`, exact. Dependabot's existing npm entry covers it.
- A test helper gives the installed kit's folder (`node_modules/@druckform/consulting-kit`). Tests
  that used the bundled kit add it as a folder kit (user-wide or project, with a temp
  `DRUCKFORM_HOME` as today) and approve it the way a user would. That covers at least
  `consulting-kit.test.ts`, `sandbox-equivalence.test.ts`, the gallery test and every other test
  that names `consulting` today.
- The Docker e2e adds the kit inside the container from the same folder (copied in by
  `run-e2e.sh`), approves it, and renders `consulting-document.md` as today.
- A kit's code needs Node 26 locally: tests that render consulting documents on Node < 26 expect
  the "needs Node 26" error, as `sandbox-equivalence` already does. Real rendering of the kit is
  covered by CI's Node 26 job and the Docker e2e (my call).
- The unit tests of the kit's own output (`finding-component.test.ts`, `findings-summary.test.ts`,
  `consulting-blocks.test.ts`) move to the kit repo, where they load the components directly; the
  kit owns its behaviour, druckform keeps the integration tests (my call).
- **Release order**, written into the release docs: before releasing druckform 0.N, publish a kit
  version that lists `0.(N-1)` and `0.N` (its CI tests both), bump the pin, then release. Between
  releases the pinned kit therefore always lists the minor druckform reports.

### 4. `DRUCKFORM_TEMPLATES_DIR` removed

- Every command checks the variable first. When it is set (to anything), the command fails before
  doing anything else with:

  ```
  DRUCKFORM_TEMPLATES_DIR is no longer supported. Put the templates into a project's templates/
  folder, or make them a kit: druck kit new <name>, move the templates into its templates/
  folder, then druck kit add -g file:<kit folder> to use it in all your documents.
  ```

- All reads of the variable go (catalog, resolver, scaffold, preview-component, owners, run,
  docker-relay). The Docker relay no longer passes it; the image no longer sets it
  (`Dockerfile`: `ENV DRUCKFORM_TEMPLATES_DIR=/work/templates` is removed, otherwise every command in
  the image would fail).
- `druck new template` writes into the project's `templates/` folder; outside a project it fails
  and says to run it in a project or to create a kit with `druck kit new`. `preview-component`
  defaults to the project's templates, then the bundled ones.
- The e2e and tests that set the variable switch to project folders or kits.

### 5. `.tgz` kits: kept copy and content-based no-op

Amends 3c's "`kit add` of an installed `.tgz`".

- **Kept copy.** Whenever a `.tgz` kit is added or installed, druckform stores the file as
  `<home>/tarballs/<sha512 hex>.tgz` (read-only, written atomically; the hex of the lock entry's
  `sha512-` integrity). The list file keeps the source exactly as the user wrote it (`file:./vendor/kit.tgz`
  in a project, the absolute path user-wide).
- **Fetching.** `add` and `install` of a `file:` `.tgz` whose lock entry names a checksum use the
  kept copy when it exists and matches; otherwise they read the source path. A missing source with
  a present copy is no longer an error.
- **Unchanged kit.** `kit add file:<x>.tgz` computes the file's checksum first. When the target list
  already has a kit of that name whose lock checksum equals it, the add is the no-op from 3c
  (`'<name>' <version> is already installed.`), whatever the path. The list file, the lock and the
  approval stay as they are; no approval is asked. (The kept copy is written if missing.)
- **Changed kit.** As in 3c: replaced or updated, and asked for approval because the path is a new
  origin (or because permissions grew).
- **Prune.** `druck kit prune` also removes kept copies that no known lockfile's checksum names, and
  lists them under `--dry-run`.

This is what makes skill and plugin delivery work: a plugin update moves `kit.tgz` to a new version
folder; an unchanged kit then does nothing, and a removed old version folder never breaks a
re-install.

### 6. Company plugins

`druck kit new <name> --plugin [--standalone] [--dir <dir>]` creates:

```
<dir>/
├── .claude-plugin/
│   ├── plugin.json          # name = kit short name, version = kit version, description
│   └── marketplace.json     # a one-plugin marketplace, so the repo can be added as a marketplace
├── skills/<short>/SKILL.md  # company rules (placeholder) + how to install and use the kit
└── kit/                     # the kit source, as `druck kit new` creates it
```

- `plugin.json` declares a dependency on the `druckform` plugin of the `druckform` marketplace;
  `marketplace.json` sets `allowCrossMarketplaceDependenciesOn: ["druckform"]` and says, in its
  description, that users add the `druckform/druckform` marketplace too.
- The company skill tells Claude to run `druck kit add -g file:${CLAUDE_PLUGIN_ROOT}/kit.tgz` before
  rendering (a no-op when unchanged), to use the kit's templates/components, and to never approve on
  the user's behalf: if druckform asks for approval, the user runs `druck approve` in a terminal.
- `--standalone`: no dependency; druckform's own `druckform` skill is copied into
  `skills/druckform/` instead. For surfaces without plugin dependencies (Cowork is unprobed; claude.ai
  chat is out of scope). druckform's npm package then has to ship `claude-plugin/skills/druckform/`.
- `druck kit pack --plugin <dir>` packs `<dir>/kit/` (as `kit pack` does) to `<dir>/kit.tgz` and sets
  `version` in `plugin.json` (and in the marketplace entry) to the kit's version, because Claude Code
  delivers new plugin files only when that version changes.
- In a `--standalone` plugin, `pack --plugin` also replaces `skills/druckform/` with the skill of
  the druckform that runs it, so the copy follows druckform releases. Company rules belong in the
  company skill; the docs say not to edit the copy (my call).
- `--skill` from 3c stays.
- Plugin dependencies work in Claude Code (CLI, desktop Code tab, VS Code). The docs say that, and
  that `--standalone` is the fallback elsewhere.

### 7. Messages

- The "contains code and needs Node 26 or later; this is Node X" error (`src/sandbox/process.ts`) and
  the `kit add` note add the way out: `Upgrade to Node 26, or render with --engine docker.`

### 8. Skills and docs

- `claude-plugin/skills/druckform/SKILL.md`: kits come from outside (`druck kit list`, `druck kit add`,
  `-g`, project `user` references); no bundled consulting kit; the consulting section becomes a short
  pointer to the kit; approvals are the user's (`druck approve` in a terminal), Claude never approves;
  where druckform renders (Claude Code, desktop Code tab; claude.ai chat: write and lint only).
- `claude-plugin/skills/druckform-authoring/SKILL.md`: `kit new` (with `--skill` / `--plugin`),
  `kit check`, `kit pack`; templates live in projects or kits, not `DRUCKFORM_TEMPLATES_DIR`.
- README, `docs/authoring.md`, `docs/extending-druckform.md`: the same; a "Company plugins" section;
  the release-order note.
- A changeset (minor) listing the removals and the moves: `template: consulting` →
  `druck kit add @druckform/consulting-kit` plus `use: [consulting]`; `DRUCKFORM_TEMPLATES_DIR` → project
  `templates/` or a kit.

## Left to the builder

- Splitting the work into tasks and the order of the druckform changes (the kit repo must be ready
  and its `.tgz` packable before the bundled copy goes; the pin needs a published 1.0.0, so until the
  user publishes, the dev dependency can point at the locally packed `.tgz` and be switched to
  `1.0.0` in the last task).
- Exact wording of new messages other than those given above, in the style of the existing ones.
- How the tests share the kit helper and the approval setup.
- Whether the gallery test generates the gallery from bundled templates only or is dropped.
