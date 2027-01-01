# druckform

druckform turns Markdown into typeset PDFs: offers, reports, letters and handbooks with a cover page, numbered figures, tables, charts and diagrams. You write plain text, or let Claude write it, and a template takes care of the look. LaTeX sets the pages, but you don't need to know it.

The website is [druckform.dev](https://druckform.dev/). It has [samples](https://druckform.dev/samples/) and the [documentation](https://druckform.dev/docs/start/install/).

## Install

You need [Node.js](https://nodejs.org/) 22.13 or later and [Docker](https://docs.docker.com/get-started/get-docker/), which has to be running.

```bash
npm install -g @druckform/core
```

Save this as `menu.md`:

```markdown
# Breakfast

:::note{title="Opening hours"}
We serve breakfast from **8:00** to 11:30.
:::

| Dish             | Price |
|------------------|------:|
| Porridge         |  4.50 |
| Eggs on toast    |  6.80 |
```

Make the PDF:

```bash
druck render menu.md
```

It is in `menu.pdf`. The first render downloads the Docker image, which takes a while.

To have Claude write and render documents, install the plugin in Claude Code:

```
/plugin marketplace add druckform/druckform
/plugin install druckform@druckform
```

## Documentation

| Section | What you find there |
|---|---|
| [Get started](https://druckform.dev/docs/start/install/) | installation, the first document, working with Claude Code |
| [Write](https://druckform.dev/docs/write/text/) | tables, figures, charts, code and everything else in a document |
| [Design](https://druckform.dev/docs/design/styles/) | colours and fonts, templates, projects |
| [Kits](https://druckform.dev/docs/kits/use/) | packages with more components and templates |
| [Extend](https://druckform.dev/docs/extend/first-component/) | your own components |
| [Reference](https://druckform.dev/docs/reference/commands/) | commands, components, settings and error messages |

## License

[MIT](LICENSE)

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
