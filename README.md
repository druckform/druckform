# Druckform

Druckform turns Markdown into styled, print-ready PDFs by way of LaTeX. It exists for a specific situation: a document gets authored by an AI agent (usually Claude), and it needs to come out looking like a properly typeset document rather than a plain Markdown export.

The name is German. A *Druckform* is the printing forme, the locked-up block of type and images that a letterpress actually prints from. It is the last thing you assemble before you pull a proof. That is more or less the job here: take loose Markdown and assemble the finished thing you hand over.

There are two ways to use it:

- **Through Claude**, which is the common case. The Claude Code plugin adds a skill that drives the `druck` CLI, handling the whole author, lint, render loop. You describe the document, Claude writes the Markdown and renders it.
- **From the command line**, if you would rather run the render engine yourself or wire it into CI.

Under the hood it is a TypeScript monorepo, shipped as a Docker image and on npm as **`@druckform/core`**: the render engine and CLI (`druck` / `druckform` binaries).

## Contents

- [Using with Claude Code](#using-with-claude-code)
- [Install and run with npm](#install-and-run-with-npm)
- [Running with Docker](#running-with-docker)
- [Permissions for code components](#permissions-for-code-components)
- [Installing kits](#installing-kits)
- [CLI reference](#cli-reference)
- [Documentation](#documentation)
- [Development](#development)
- [Testing the CLI locally with Claude Code](#testing-the-cli-locally-with-claude-code)
- [End-to-end test: npm-installed CLI with the Docker backend](#end-to-end-test-npm-installed-cli-with-the-docker-backend)

## Using with Claude Code

This is the intended way to use Druckform day to day. Install the Druckform Claude Code plugin:

```
/plugin marketplace add druckform/druckform
/plugin install druckform@druckform
```

This adds the `/druckform:druckform` skill, which gives Claude the authoring workflow and shells out to the `druck` CLI to do the actual rendering. From there you can just ask Claude to produce a document and it handles the render.

**Requirements:** the `druck` CLI on your `PATH` (see [Install and run with npm](#install-and-run-with-npm)). The CLI uses Docker as its rendering backend automatically, so you do not need to install the LaTeX toolchain yourself.

**Where it renders.** The plugin works wherever Claude Code runs: in the terminal, in the desktop app's Code tab and in VS Code. In claude.ai chat druckform installs but cannot render, because the chat sandbox blocks the hosts Tectonic loads its LaTeX packages from; there Claude writes the Markdown and checks it with `druck lint`, and you render it elsewhere. Cowork is untested.

See [Text and links](docs/write/text.md) for the document format and [the skill](claude-plugin/skills/druckform/SKILL.md) for the authoring workflow.

## Install and run with npm

To get the CLI on its own, install the package globally:

```bash
npm install -g @druckform/core
```

That puts the `druck` (and `druckform`) binary on your `PATH`. Render a document with:

```bash
druck render document.md      # writes document.pdf next to it
```

`--template`, `--style`, `--assets` and `--out` change the template, the style, the folder of the images and the PDF's path. To set template and style for a whole folder, or to use your own templates and components, create a project with a `druckform.yaml`: see [Projects](docs/design/projects.md).

This route requires Node.js 22.13 or later. For the actual rendering, the CLI uses Docker as a backend automatically, so you do not need to install the LaTeX toolchain (Tectonic, PlantUML, Graphviz, mermaid, librsvg) yourself. If you would rather render fully locally without Docker, install those tools and see [System dependencies](#system-dependencies).

## Running with Docker

You can also call the Docker image directly, without installing the CLI. This is essentially what the CLI does for you under the hood, and it is handy for CI or one-off renders:

```bash
# Render a document
docker run --rm \
  -v "$(pwd):/work" \
  ghcr.io/druckform/druckform:latest \
  render document.md --template base --style style.yaml --out out.pdf
```

Mount your working directory to `/work`. Paths start there, and the container sees no files outside of this folder.

In the image, Tectonic runs under Landlock: it can read only the system folders and the files the render uses, and write only to its work folder and its package cache. Raw LaTeX that opens other files, such as `\input` of a file next to the document, fails there. Renders without Docker, on your own toolchain, are not contained. The Docker host needs Linux 5.13 or later with Landlock enabled. In a long-lived container (for example a CI job container, or one with a mounted cache), a document can change Tectonic's package cache and so affect later renders in that container; the CLI's relay starts a fresh `--rm` container for each command, which avoids this.

**Apple Silicon (arm64):** the image is built multi-arch (linux/amd64 + linux/arm64), so it runs natively on Apple Silicon, both directly and via `druck --engine docker`. Older tags were amd64-only; if you pin one and Docker reports `no matching manifest for linux/arm64`, force emulation with `DRUCK_DOCKER_PLATFORM=linux/amd64` (when using the `druck` CLI) or `--platform linux/amd64` (with `docker run` directly). Emulated renders are slower, so prefer a multi-arch tag.

See [Text and links](docs/write/text.md) for the document format and the [component reference](docs/reference/components.md) for the available components.

## Permissions for code components

TypeScript and JavaScript components that come from a project (its `components/` and
`templates/*/components/`) or from a kit do not run inside druckform. Each owner of such code
(the project, or the kit) gets its own Node process, started with Node's permission model. That process can read its own folder and nothing else. It cannot
use the network, write files, start programs, or see environment variables, unless the project
allows it in `druckform.yaml`:

```yaml
permissions:
  network: true          # any host
  readProject: true      # read files below the project folder
  writeProject: true     # write files below the project folder
  programs: true         # start other programs: the code can do anything you can
  env: [EXCHANGE_API_KEY] # pass only these environment variables
```

A missing key, `false` and an empty `env` all mean "not allowed". A kit declares its
permissions in its `package.json` (see [Installing kits](#installing-kits)). The bundled
templates run inside druckform as before.

**Approval.** `druck render` and `druck preview-component` use the permissions only after you
approve them. In a terminal they show the list and ask `y/N`. Elsewhere, for example when Claude
runs the command, they stop with an error that names `druck approve`. Run it yourself, in a
terminal, in the project folder (or pass `--dir`):

```bash
druck approve
```

It shows each permission with what it means and asks. It has no `--yes`, and it and the
prompt need a terminal, which keeps Claude and scripts from approving by accident. A program
that fakes a terminal can still answer them. The approval is stored in
`~/.druckform/approvals.yaml` under the project's real path. A smaller list keeps working; a
list that asks for anything new asks again. `lint`, `doctor`, `components` and `templates` run
the code with no permissions and need no approval. `doctor` notes permissions that are not
approved yet, but does not fail because of them.

**Docker.** When the CLI relays to Docker, it checks the approval on your machine first (and
asks there if it can). The container gets your approvals file read-only and the approved `env`
variables. The image runs Node 26, so the network is blocked there for code that did not declare
it. If you call the image yourself, set `DRUCKFORM_HOME` to a folder holding `approvals.yaml`
and mount it; the approval must name the project's path inside the container.

**Node 22 and 24.** Project code also runs in the restricted process on Node 22.13 and 24, but
their permission model cannot block the network. There, project code can use the network
without declaring it. `ctx.permissions.network` still says `false` unless it was declared and
approved. Kits with code need Node 26.

**Limits.** The process makes mistakes and casual misuse fail. It is not a guarantee:

- Node's permission model reliably blocks accidental and casual access. It does not stop
  deliberately malicious code that finds a bug in it.
- An approved permission gives more than its purpose: code with `network` can send the text it
  is rendering anywhere.
- `programs` means the code can do anything you can.
- Signals to your other processes are not blocked.
- On Node 22 and 24, project code can use the network without declaring it.
- LaTeX produced by any code, and by YAML-only kits, is not covered. It is contained only in
  Docker (see [Running with Docker](#running-with-docker)).
- A call to a component that takes longer than 30 s stops the process, and the error says it
  "did not finish within 30 s". The heap is capped at 512 MB. A stopped process is not started
  again within the same command.

## Installing kits

A kit adds components (and sometimes templates) to any template; a document turns it on with
`use:`. druckform itself ships no kit. You install kits from npm, from a git repository, from a
packed `.tgz` file or from a folder:

```bash
druck kit add @acme/druckform-kit                      # npm, the latest version as ^x.y.z
druck kit add @acme/druckform-kit@^1.2.0               # npm, a range
druck kit add git+https://git.acme.dev/letters.git#v2.0.1   # git, a tag, branch or full commit
druck kit add ./vendor/legal-kit-1.0.0.tgz             # a packed file
druck kit add ../draft-kit --alias draft               # a folder, used in place
druck kit remove @acme/druckform-kit
druck kit install                                      # after a clone or pull
druck kit add user:legal-kit                           # a kit from your own user-wide list
```

`kit add` fetches and checks the kit, lists it under `kits:` in `druckform.yaml` and writes
`druckform.lock` next to it. Outside a project, or with `-g`, the kit goes into your user-wide
list, `~/.druckform/kits.yaml` with `~/.druckform/kits.lock`, which applies wherever no project
does. A project only sees the kits it lists. `--alias` gives a kit a short name for `use:` and
`template:`. npm kits need `npm`, git kits need `git`. From the project's `.npmrc` druckform
reads only `registry` and `@scope:registry`; everything else, including auth tokens, comes from
your own `~/.npmrc`. A git kit names a tag, a branch or a full commit; `kit install` refuses a
lockfile whose commit is not the one the tag names, and follows a branch to its current head.

**The consulting kit.** The findings components (`finding`, `impact`, `evidence`,
`recommendation`, `findings-summary`, `exec-summary`, `appendix`) are the kit
`@druckform/consulting-kit`, installed like any other: `druck kit add @druckform/consulting-kit`
in a project, `-g` for all your documents, or from git with
`git+https://github.com/druckform/consulting-kit#v1.0.0`. Documents then name it with
`use: [consulting]`. Its `finding` component is code, so it renders locally only on Node 26 or
later; on older Node, render with `--engine docker`. See the kit's
[README](https://github.com/druckform/consulting-kit).

**Commit `druckform.lock`.** It pins each kit's exact version, where it came from and its
checksum, plus the permissions it asks for, so a change shows in a review. `druck kit install`
makes your machine match it: it fetches what is missing into `~/.druckform/kits/` and refuses a
kit whose checksum differs. A render never downloads anything; a kit that is listed but not
installed is an error that names `druck kit install`. `kit remove` takes a kit out of the list
and the lockfile; the copy in `~/.druckform/kits/` stays, as other projects may use it.

**Updates.** `druck kit outdated [-g] [--json]` lists the kits that have something newer.
`druck kit update [name] [-g]` brings them up to date and rewrites the lockfile in one go; if one
kit cannot be reached, nothing is changed. npm kits move to the newest version inside their
range. A git kit that follows a branch moves to the branch's head (`Updated 'letters' 3f2a9c1 →
8b7d0e4.`). A git tag or raw commit, a `.tgz` file and a folder stay where they are, and the
command says so. Adding a kit that is already installed prints `'<name>' <version> is already
installed.`, or `Updated …` / `Replaced …` when the version changed.

**`.tgz` kits.** druckform keeps a copy of every `.tgz` kit it adds or installs, under
`~/.druckform/tarballs/<checksum>.tgz`; the kit list keeps the path as you wrote it. `kit install`
uses the copy when the file is gone, so a moved or deleted `.tgz` no longer breaks a re-install.
Adding a `.tgz` whose content is already installed under that name does nothing, from whatever
path, and asks for no approval: `'<name>' <version> is already installed.` A changed file
replaces the kit as before and, from a new path, asks for approval again.

**Your own kits in a project.** A kit you installed user-wide can be named in a project without
repeating its source: `"legal-kit": user` or `{ source: user, alias: legal }` under `kits:`, or
`druck kit add user:legal-kit`. The lockfile records that the kit comes from your own list, and
each person resolves it from their own `~/.druckform/kits.yaml`. A teammate who does not have the
kit gets a message that says how to install it. `user` is not allowed in the user-wide list itself.

**LaTeX packages.** A kit that needs LaTeX packages lists them in its `package.json`:
`"druckform": { "latex": ["lipsum"] }` (letters, digits and `-`). `kit add`, `kit install` and
`kit update` then prepare a local Docker image, `druckform-latex:<hash>`, on top of the druckform
image, with those packages already loaded, and warm the local Tectonic cache. Docker renders use
that image, so they do not download packages; if it is missing, the render still works, prints a
note, and downloads them. Without Docker, `kit add` says so and carries on; run `druck kit install`
once Docker runs. `druck doctor` notes a missing image.

**Housekeeping.** `druck kit prune [--dry-run]` removes cached kit copies, kept `.tgz` copies and
prepared `druckform-latex` Docker images that no lockfile you have used needs any more, including leftover
probe images and images built for another druckform base. druckform remembers those lockfiles in
`~/.druckform/lockfiles.yaml`. `--dry-run` lists the folders, files and images without removing them.

**Writing a kit.** `druck kit new <name> [--dir <folder>] [--skill]` creates a kit, `druck kit check`
checks it and renders its `example.md`, and `druck kit pack` makes the file you publish or hand
out. With `--skill` the kit sits in `kit/` and a `skill/SKILL.md` is added; `druck kit pack --skill
<dir>` then writes `<dir>/kit.tgz`, so one skill folder carries the kit and installs it with
`druck kit add -g file:<skill>/kit.tgz` before rendering. With `--plugin` the folder becomes a
Claude Code plugin that hands a company's kit to its users; `druck kit pack --plugin <dir>` fills
it (see [Company plugins](docs/kits/company-plugins.md)). Details are in
[Create a kit](docs/kits/create.md).

**Approval.** A kit's code components run in their own restricted process, like a project's,
with the permissions the kit declares (see
[Permissions for code components](#permissions-for-code-components)). Each user approves them
once, on their own machine; the lockfile never holds an approval. The approval is tied to the
kit's name and where it came from: the npm registry, the git repository, the real path of the
`.tgz` file or of the folder; a git kit pinned to a raw commit is approved for that commit
alone. So a project can't point an approved name at a fork's commit or another registry without
you being asked again. A newer version from the same place asks again only
when it wants more than you approved. `kit add`, `kit install` and `kit update` ask right away in a terminal;
elsewhere they finish and tell you to run `druck approve`, which also asks for the kits.
`doctor` notes kits that are not approved yet without failing. A kit that grants nothing, or
has no code components, needs no approval. Approving is always your step: Claude tells you to
run `druck approve` and never answers the prompt for you.

**Docker.** When the CLI relays to Docker, it checks the kits' approvals first, mounts the
installed kits, your kit list and your approvals file read-only, and passes the approved `env`
variables of the kits. Rendering locally adds a warning for each kit from outside druckform: its
LaTeX is contained only in Docker.

**Limits.**

- Approving a kit trusts its author with what the permissions allow; the limits of the
  restricted process above apply.
- Rendering an untrusted repository locally is unsafe even without kits: its LaTeX can read and
  write files. Use Docker.
- Folder kits are not pinned: whatever is in the folder at render time runs.
- For git kits, the checksum covers the checked-out files, not the repository history.

How to build and publish a kit is in [Create a kit](docs/kits/create.md).

## CLI reference

```
druck templates [--json]
druck components --template <name> [--use <kits>] [--json]
druck kit list  [--json]
druck kit add <spec> [-g] [--alias <name>]
#   spec: npm name[@range], git+<url>#<tag>, a .tgz file, a folder or user:<name>; -g: the user-wide list
druck kit remove <name> [-g]
druck kit install [-g]
#   install what druckform.lock (or ~/.druckform/kits.lock) lists
druck kit outdated [-g] [--json]
druck kit update [name] [-g]
druck kit prune [--dry-run]
druck kit new <name> [--dir <folder>] [--skill | --plugin [--standalone]] [--json]
druck kit check [folder] [--json]
druck kit pack [folder] [--out <file>] [--skill <dir>]
druck kit pack --plugin <dir>
#   packs <dir>/kit to <dir>/kit.tgz and sets the plugin's version to the kit's
druck lint     <document> [--template <name>] [--style <file>] [--json]
druck doctor   --template <name> [--use <kits>] [--json]
druck render            <document> [--template <name>] [--style <file>] [--assets <dir>] [--out <file>] [--json]
#   without --template: the document's `template:`, else the project's, else base
druck preview-component --template <name> --name <component> --out <file> [--use <kits>] [--params <json>] [--children <text>] [--style <file>] [--watch] [--json]
druck new component     --name <name> [--template <name>] [--format ts|yaml] [--accepts-children]
#   without --template: writes to the project's components/
druck new template      --name <name> [--extends <parent>]
#   in a project: writes to the project's templates/
druck approve           [--dir <folder>]
#   approve the permissions in druckform.yaml and of the kits; needs a terminal
```

Use `--json` to get machine-readable output on stdout.

## Documentation

- [Get started](docs/start/install.md): installation, the first document, working with Claude Code
- [Write](docs/write/text.md): text, tables, figures, charts, code and everything else in a document
- [Design](docs/design/styles.md): colours and fonts, templates, page layout, projects
- [Kits](docs/kits/use.md): install, create and share packages with more components and templates
- [Extend](docs/extend/first-component.md): your own components, overrides and permissions
- [Reference](docs/reference/commands.md): commands, [components](docs/reference/components.md), styles, Docker, environment and [error messages](docs/reference/errors.md)
- [Internals](docs/contributing/internals.md): how druckform works, for contributors

## Development

```bash
pnpm install
pnpm turbo build
pnpm turbo test
```

Requires pnpm ≥ 9, Node.js 22.13 or later. Some sandbox tests run only on Node 26.

## Testing the CLI locally with Claude Code

To try your local build with Claude Code instead of the published packages:

1. **Build the packages:**

   ```bash
   pnpm install
   pnpm turbo build
   ```

2. **Put the built CLI on your `PATH`** (it has a shebang and is executable; any directory on your `PATH` works):

   ```bash
   mkdir -p ~/.local/bin
   ln -sf /ABS/PATH/druckform/packages/druckform/dist/cli.js ~/.local/bin/druck
   ```

   With the default `--engine auto`, a machine without the LaTeX toolchain relays `render` to the published Docker image, so the render runs the released code, not your checkout. To render with your local build, either install the [system dependencies](#system-dependencies) and set `DRUCK_ENGINE=local`, or build the image (`docker build -t druckform:dev .`) and set `DRUCK_DOCKER_IMAGE=druckform:dev`.

   A Claude instance started from the macOS GUI app may not inherit your shell `PATH`; launch `claude` from a terminal.

3. **Symlink the skill.** Claude Code discovers skills under `.claude/skills/`, so link the skill directory into the test project (or `~/.claude/skills/` to make it available everywhere):

   ```bash
   # project-level (just this test project)
   mkdir -p .claude/skills
   ln -s /ABS/PATH/druckform/claude-plugin/skills/druckform .claude/skills/druckform

   # or, for user-level (all projects)
   mkdir -p ~/.claude/skills
   ln -s /ABS/PATH/druckform/claude-plugin/skills/druckform ~/.claude/skills/druckform
   ```

   A symlink means edits to `SKILL.md` in your checkout show up immediately, with no copy to keep in sync.

4. **Start Claude Code** in that project, confirm the skill is picked up (`/druckform` or `/help`), and ask it to render a document. Rebuild (`pnpm turbo build`) after code changes.

> Tip: to exercise the CLI directly without Claude, call the built binary, e.g. `node packages/druckform/dist/cli.js templates --json` or `... render document.md`.

### System dependencies

Rendering shells out to external tools, so a local (non-Docker) setup needs these on your `PATH`:

| Tool                      | Used for                    | Binary           |
| ------------------------- | --------------------------- | ---------------- |
| Node.js ≥ 22.13, pnpm ≥ 9 | build & run                 | `node`, `pnpm`   |
| Tectonic                  | LaTeX to PDF                | `tectonic`       |
| JRE (Java) + PlantUML jar | PlantUML diagrams           | `java`           |
| Graphviz                  | PlantUML layout             | `dot`            |
| mermaid-cli               | Mermaid diagrams            | `mmdc`           |
| librsvg                   | SVG to PDF conversion       | `rsvg-convert`   |

On macOS with Homebrew:

```bash
brew install tectonic graphviz librsvg openjdk node pnpm
npm install -g @mermaid-js/mermaid-cli   # provides mmdc (downloads Chromium)
# PlantUML: download the jar, then point druckform at it
brew install plantuml   # or grab plantuml.jar manually
export PLANTUML_JAR="$(brew --prefix)/opt/plantuml/libexec/plantuml.jar"
```

`PLANTUML_JAR` defaults to `/usr/local/lib/plantuml.jar`; set it to wherever your jar lives. mermaid-cli needs Chromium: if `mmdc` can't find one, set `PUPPETEER_EXECUTABLE_PATH` to a Chromium/Chrome binary.

If installing all of this locally is impractical, use the Docker image instead. It bundles every dependency.

### Tectonic cache

The renderer runs Tectonic with network access, so on the first render Tectonic downloads the LaTeX format, packages, and Latin Modern fonts into its cache (`~/Library/Caches/Tectonic` on macOS, `~/.cache/Tectonic` on Linux). The first render is therefore slower; subsequent renders reuse the cache. The Docker image pre-warms this cache at build time so the network is only needed if a document pulls in a package the image didn't cache.

If you need fully offline / hermetic rendering, pre-warm the cache once by compiling a representative document, then run Tectonic with `--only-cached`. (The renderer no longer passes `--only-cached` itself.)

### Fonts

The bundled example style requests `Liberation Serif` / `Liberation Mono`, which the Docker image installs but a local machine usually lacks. `fontspec` then fails with *"The font … cannot be found."* Either install them (`brew install --cask font-liberation`, plus Noto) or use a style with **no `fonts` block**, which falls back to Latin Modern (bundled with Tectonic).

### Docker smoke test

To verify the published image builds and the CLI contracts hold, run the smoke test (requires Docker):

```bash
./tests/docker-smoke.sh                 # builds druckform:local and exercises the CLI
./tests/docker-smoke.sh my-image:tag    # use a custom image tag
```

This runs `druck` *inside* the image, via its entrypoint. It does not cover the
path most people actually use, which is the next section.

### End-to-end test: npm-installed CLI with the Docker backend

The smoke test above calls the image directly, so it never touches the code that
decides to relay a render into Docker, and it stops before rendering a PDF. The
e2e suite covers that path:

```bash
./tests/e2e/run-e2e.sh                    # full run
./tests/e2e/run-e2e.sh my-image:tag       # use a specific image tag
E2E_SKIP_BUILD=1 ./tests/e2e/run-e2e.sh   # reuse an already-built image
```

`E2E_SKIP_BUILD=1` refuses to run when the image was built from different source
than your working tree. The render relays *into* the image, so a stale one tests
the old CLI and reports the difference as a missing template or component rather
than as a stale image. Rebuild, or set `E2E_ALLOW_STALE_IMAGE=1` if that is what
you meant.

The check reads a `com.druckform.source-sha` label that the build stamps onto the
image, so it also covers images built elsewhere — CI builds its own for the shared
buildx cache. Build the image by hand and it carries no label, and the guard says
so rather than assuming the worst; stamp one on with:

```bash
docker build --build-arg DRUCKFORM_SOURCE_SHA="$(tests/e2e/source-fingerprint.sh)" \
  -t druckform:e2e .
```

`tests/e2e/test-stale-image-guard.sh` covers the guard on its own, in seconds,
without the suite behind it.

It builds the image, packs both npm tarballs, and starts a privileged harness
container — a bare Debian box that installs Node 22 and Docker, then runs its own
nested `dockerd`. Inside it, the packed CLI is installed with `npm install -g` and
driven the way a user drives it. Deliberately, the harness has none of
`tectonic` / `mmdc` / `java` / `rsvg-convert`, so `--engine auto` has to fall back
to Docker.

What that buys you, none of which the smoke test can check:

- the packed tarball installs and puts `druck` on `PATH`
- the `files` allowlist in `package.json` actually ships the bundled templates
- `--engine auto` resolves to `docker` on a machine with no LaTeX toolchain, and
  `--engine local` fails with usable guidance instead of a stack trace
- a missing `docker` binary exits 127 with the documented hint
- real PDFs come out, with Mermaid and PlantUML diagrams that carry real text
- a kit added with `druck kit add -g` renders through the relay
- a project outside the current folder, with its own template, survives the identity
  bind-mount, including TypeScript components, auto-discovery and overrides
- failures still exit non-zero and still emit the `--json` contract after the
  relay

Rendered PDFs, extracted text and every captured log land in
`tests/e2e/.staging/artifacts/` (also uploaded as a CI artifact on failure).

**Requirements:** Docker with `--privileged` available, since the harness runs a
nested daemon. Expect roughly 10 minutes cold. In CI this is the
`CLI + Docker Backend E2E` workflow, which runs on pull requests and on demand.
