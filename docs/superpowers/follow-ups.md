# Follow-ups

Things found during the build and deliberately left for later. None of them blocked a merge.
Strike an item through (or delete it) when it is done. Items marked *(check)* may already have been
fixed by a later step and need a quick look first.

## Agreed for right after the kits release

- Move the TS loader's temporary `.mjs` files out of component folders: resolve bare imports at
  bundle time, one temp folder per run.
- Delete the leftover `.druckform-tmp-*.mjs` files in `packages/druckform/templates/base/components/`.
- PlantUML `skinRef` has no effect (`!include` comes before `@startuml`). Fix on `main`.

## Found while writing the website

Seen with druckform 0.8.0. The pages describe the behaviour as it is, so when a bug is fixed, the
sentence named after the arrow changes or goes. The most important ones come first.

- A figure or chart with a caption between two paragraphs merges them into one. → `write/figures.md`,
  "Figures between two paragraphs" (the whole section), and the last sentence of the introduction of
  `write/charts.md`.
- `druck kit check` fails for every kit on a Mac with Docker ("listed in … but not installed"): the lock
  file has a path relative to `/private/var/…`, the container resolves it from `/var/…`. The same happens
  to folder and `.tgz` kits if the project or `DRUCKFORM_HOME` is reached through a symlink. →
  `kits/create.md`, "Check it" (`TMPDIR=/private/tmp`), and `kits/company-plugins.md`, "Pack and publish".
- The colours `chart1` to `chart8`, and every other name with a digit or hyphen under `colors` and
  `spacing`, stop the render with "Missing \begin{document}". Lint accepts them. → "Use only letters" in
  `design/styles.md`, "Colours", `design/page-layout.md`, "Common changes", and `reference/style.md`,
  "Colours" and "Spacing". `reference/style.md`, "Colours of charts", and "Charts" in the druckform
  skill can then name `chart1` to `chart8`.
- `:ref` to a figure that doesn't exist prints `??` without a warning. → `write/figures.md`, "Options", and
  `reference/errors.md`, "Links and references".
- Paragraphs run together at the edges of `:::internal`, `:::draft`, `::include` and every hidden
  component. → `write/profiles.md`, "Where to place hidden parts", and the last rule in
  `write/several-files.md`, "Rules".
- Characters that the font lacks leave a gap without a warning, for example Cyrillic in the default font.
  XeTeX writes "Missing character" into the log, so druckform can report them. Worth fixing before the
  website launch. → `write/text.md`, "Special characters".
- A long word or web address in the text can run over the margin, even over the edge of the paper, without
  a warning. TeX writes "Overfull \hbox" into the log, so druckform can report it. → the letter kit's
  README, "If you get a message instead of a PDF".
- Straight double quotes print as two closing quotes. → `write/text.md`, "Special characters".
- Lint misses missing images, and an SVG or WebP image in a document stops the render. → the introduction
  of `write/figures.md`, and `reference/errors.md`, "Images and diagrams".
- An unknown `accent` passes lint and stops the render with "Undefined control sequence". →
  `write/components.md`, "Callouts", and `reference/errors.md`, "LaTeX".
- An unknown colour under `defaults` in `template.yaml` passes lint and `doctor`. → `design/templates.md`,
  "Check with druck doctor".
- Pie charts, radar charts and risk matrices can run off the page without a warning. → `write/charts.md`,
  "If a chart runs off the page".
- A missing required option is reported as JSON. → `reference/errors.md`, "Components".
- `{{fm.date}}` in a YAML component prints `fm.date` if the document has no date, and an option without a
  value prints its name. → `design/page-layout.md`, "Header and footer", and `extend/first-component.md`,
  "The component file" and "What you can write in emits".
- A missing required key in the frontmatter is an error in lint, but `render` writes the PDF. →
  `reference/errors.md`, "Beginning of the document".
- The PlantUML colours from the style (`skinRef`) never work, and the key gives no warning. →
  `write/diagrams.md`, "Colours", and `reference/style.md`, "Diagrams". The druckform skill still
  recommends `skinRef`, under "Diagrams" and "Style File".
- The image doesn't work with `docker run --user`, because druckform writes a temporary file into its own
  template folder. On Linux the PDF belongs to `root`. → `reference/docker.md`, "Run the image yourself".
- `druck kit check` accepts `--engine` and ignores it. → `reference/docker.md`, "When Docker is used", and
  the table of common options at the top of `reference/commands.md`.
- `druck kit install` moves a git branch kit to a newer commit than the lock file names. → `kits/use.md`,
  "Share a project and its kits", and `contributing/internals.md`, "Installed kits".
- `fancyhdr` isn't in the Docker image, so every render with a header downloads it. →
  `design/page-layout.md`, the last paragraph of "Header and footer".
- Axes print 10000 as 1 with the factor 10⁴. → `write/charts.md`, "How to write numbers".
- `values` has no effect on a waterfall chart, and lint doesn't say so. → `write/charts.md`, "Waterfall".
- `::glossary{pages=true}` prints "coffee., p. 1" after an explanation with a full stop. →
  `write/glossary.md`, "Glossary".
- `druck preview-component --params` fails if a value contains a quotation mark. →
  `reference/commands.md`, "druck preview-component".
- A style error always names `style.yaml`, and a missing `--style` file gives a raw `ENOENT`. →
  `design/styles.md`, "Find mistakes", and `reference/errors.md`, "Style".
- A `template.yaml` without `name` is listed as `undefined`. → `reference/errors.md`, "Start and project".
- Consulting kit: its headings are English in every language. → `kits/consulting.md`, "Language".

Not mentioned in the docs:

- Rendering: a chart moved to the next page can push a later one over the footer; a document whose whole
  content is hidden stops with "LaTeX compilation failed"; bar charts with small counts get steps of 0.2
  or 0.5; Mermaid draws edges through their labels; diagrams can't use a project's own font.
- Lint is silent about unknown options of a component, the wrong number of colons (`::badge`), a missing
  `themeVariablesRef` file, a page layout without a place for the text and a `render` that returns a
  number. An invalid `profile` hides other errors in the frontmatter.
- Messages: a missing image names the first line of the text block; a Mermaid mistake prints a stack trace
  twice; an invalid `DRUCK_ENGINE` prints the whole help and a stack trace; `--template` given twice says
  "Template not found: 'base,base'"; a YAML component without `params` says "Cannot convert undefined or
  null to object".
- The hint of `doctor` recommends `tokenRef("accent")`. That adds a required option; only
  `meta.requiredTokens` fits a colour that the code names itself.
- Without Docker, code components below a `tsconfig.json` with an `extends` that can't be resolved print
  an esbuild warning each. Everyone who renders `site/samples/` in a fresh clone sees them.
- One broken template stops all documents of the project, also those that use another template.
- Ending `preview-component --watch` with a signal leaves its container running.
- `druck kit new`: the README it writes names a render command that fails outside a project, and the
  plugin's `SKILL.md` says that `template:` is enough, but the kit's components also need `use:`.
- Consulting kit 1.0.0: the line above a second finding is indented and runs into the margin, and the line
  of the summary touches its title.

Releases:

- If the Docker build fails after the npm publish, running the workflow again doesn't repair it: nothing is
  left to publish, so the image and the website are skipped and the run is green. That version then has no
  image. A way to build the image for a tag by hand is missing. → `.github/workflows/README.md`, "If
  publishing fails after a release".
- If a push with a changeset replaces the waiting run of a version PR, that version isn't published. To
  recover, merge the new version PR, which publishes the changes under the next number. `queue: max` under
  `concurrency` may avoid the case. → `.github/workflows/README.md`, "If you push to `main` during a
  release".
- `sync-docs-version.mjs` can't leave out a version that a page names on purpose.

## Found while building the letter kit

- A YAML component can't load a file of its template, such as a logo, because only TypeScript has
  `ctx.asset`. A slot such as `{{asset.logo.svg}}` would let a company write a letterhead in YAML alone.
- In `x: { extends: other-template.x }` the resolver ignores the template name and uses the version of
  `x` that the chain has merged so far (`template/resolver.ts`). Only a kit name as owner is checked.
- Tectonic 0.17 lists an undefined command twice: "Undefined control sequence" and "Undefined LaTeX
  command".

## Website

Put off until after the launch, unless an item says otherwise:

- Before launch: look at the site once in Safari and in Firefox. So far only Chromium was tested.
- Links from the sample pages to GitHub lead to `main` instead of the published release, and the clone
  command gets `main` too.
- No Content-Security-Policy in `site/public/_headers`.
- `site.yml` builds and deploys in one job. With a separate deploy job, install scripts of npm packages
  wouldn't run in the job that has the Cloudflare token.
- `SITE_PUBLISH` has two meanings: the repository variable turns on publishing after a release, the
  environment variable makes the build refuse placeholders. Rename one.
- The alt text of the audit's first page is in `src/samples.ts` and in `src/pages/index.astro`.
- No test compares the messages in `docs/reference/errors.md` with the source.
- `site/` isn't in `.dockerignore`, so a local image build sends it to Docker.
- `site/` has no `typecheck` script.
- The Dockerfile downloads the PlantUML jar without checking a checksum.
- The headline of the home page is larger at 900 px width than at 960 px.

## Kits — worth doing first

- Docker probes (`docker info`, `docker image inspect`) have no timeout; a hung daemon blocks `kit add`,
  `install`, `update` and renders. npm and git fetches have no timeout either.
- `druck kit pack` cannot pack kits in pnpm workspaces or with npm `file:` dependencies (it says so
  clearly now).
- `druck kit update`: one unreachable kit stops the whole update (matches the spec; decide whether to
  update the reachable ones and report the rest).
- Flaky: `tests/unit/reference-types.test.ts` sometimes fails at file level under load.

## Kits — step 1 (kit format)

- *(check)* Linked kit folders are skipped silently; `kit.yaml` accepts some wrong value types and
  unusable component names; some errors don't name the kit; one broken kit stops all commands.
- `doctor`'s compatibility comparison samples too many values (can hang on complex patterns, odd samples
  like `1e+21`); no warning for a fixed label in an override used with a prefix; two incompatible
  overridden kits block the check; misleading message when a label is used but the kit component has
  no reference type; `base` overrides only compared with the parent; a dropped default can make a
  setting required without a finding; a failing async check prints a stack trace; an alias of a chart
  redrawn under another internal name isn't reported.
- Clash errors always suggest prefix `kit2`, also for `--use`; short kit name in `extends` gives a
  misleading hint; `preview-component --children` gives no kit hint; `preview-component --watch`
  crashes if the template folder is missing; components named `constructor`/`toString` crash `lint`
  and `render`; `druck new template --name base` prints a stack trace; findings in a table cell get the
  line of the text block, not of the row (`parse/inline-walk.ts`).
- A colour and a length with the same name give a LaTeX error; a colour name in different case is
  defined twice; an alias overridden in the same file as its target loses its reference type; an alias
  whose target was removed can get a wrong reference-type prefix; a broken, replaced component file
  stops the template; alias errors can appear earlier than before.
- `merge.ts` should be split; values computed/loaded twice; avoidable casts. Test gaps: reserved names,
  table captions/headers, TS components in live preview, gallery headings, component order, a user
  template named `consulting`. The two-PDF render test is skipped where LaTeX isn't installed
  (possibly CI). Leftover temp files can end up in a locally built Docker image.

## Kits — step 2 (projects)

- `lint` doesn't check theme files.
- No message when two component files share a name or a file has no name; unclear error for missing
  `params`; `new component` accepts reserved names such as `raw`.
- `preview-component --watch` ignores changes to the style or `druckform.yaml`.
- `doctor`: one rare name clash gives a misleading message.
- An old `.druck.log` stays after a later success; a write-protected PDF is replaced; `console.dir`
  still breaks `--json`.

## Kits — LaTeX containment

- The host-kernel hint appears on every `setpriv` failure; the message can end in "..".
- A symlink inside a template or assets folder can point elsewhere and LaTeX can read it (only matters
  for untrusted folders).
- Docs: a `\usepackage` with a full path prints a warning; SVGs inside a folder from `ctx.asset` aren't
  converted.
- A typo in the containment variable's value would turn containment off (only the image sets it).

## Kits — 3a (restricted process)

- SIGTERM during a long call can take up to 30 s (Ctrl-C unaffected).
- `--json=true` isn't recognized when Docker refuses a project.
- Component files with upper-case extensions (`.TS`) are found but can't be bundled (fails closed).
- Code in hidden folders or `node_modules` makes `render` stop with "run `druck approve`" instead of
  asking.
- A project at the home folder with `writeProject` could change its own approvals.
- macOS: a project under a symlinked folder like `/tmp` can't be approved for Docker (fails closed).
- A late error from a component's leftover background code can fail a later call.
- With `--json` in a terminal, the approval prompt appears before the JSON.
- Watch mode: rename-on-save editors aren't noticed; two prompts can appear at once.
- *(check)* A kit's approved environment variables passed into Docker.

## Kits — 3b (installing)

- `kits:` block: a missing final newline or Windows line endings aren't kept; errors in `kits.yaml`
  don't name the file.
- Unpacking: rare Unicode letter pairs aren't treated as the same name (fails closed); names differing
  only in case are refused; the render quick check misses a same-size edit (`install` catches it); a
  folder named `.druckform-origin` fails with a generic error.
- Malformed version lists give a plain error; kit warnings show only in `render`, not `lint`; a `.ts`
  file that isn't a component no longer counts as code.
- A listed but uninstalled kit stops `druck approve`; an unreadable approvals file shows every kit as
  unapproved without saying why; after a refusal, later kits aren't asked and the message doesn't say
  so; emptying `kits:` by hand leaves old lockfile entries; programming errors lose their stack trace;
  `kit list` reports internal test folders as bundled.
- Docker: with `--json` a kit refusal is labelled a project error; README note on calling the image
  yourself is incomplete; user-wide kit files are also mounted inside a project (read-only, ignored).
- The project's `.npmrc` is read only next to `druckform.yaml`; `tar.umask` / `core.attributesFile`
  can change a git kit's checksum (fails closed); Windows `npm.cmd`; symlinked paths in Docker.

## Kits — 3c (maintenance)

- `user:` name check is looser than npm's; `add user:` outside a project is untested.
- The process runner ignores a custom environment.
- With `-g` inside a project the "Docker not available" line can print twice.
- Prerelease versions (`rc.10` vs `rc.9`) sort lexicographically in "Updated" lines.
- `commands.ts` is about 730 lines.
- `doctor` silently skips the image note when the kit list can't be loaded; "not prepared" is shown
  when the base image is missing.
- `outdated` shows the first error line even when it is a `warning:` line.
- `update`: rollback path untested; "stays at" can show the long `refs/tags/…` form.
- `kit check`: templates extending a bundled kit's template aren't resolved; images referenced from
  `example.md` relative to the kit aren't found; render errors span several lines.
- `pack`: `fs.globSync` is experimental on Node 22; one `check` warning filtered by text; `main` and
  the kit's own optional dependencies are ignored; a failed validation names the `.partial` file.
- `prune`: `--dry-run` rewrites the lockfile record; a recorded lockfile whose parent became a file
  stops `prune` until the record is edited.
- Bundled kits' `druckform.latex` never reaches the prepared image.

## Kits — step 4

- Cowork is unprobed: plugin dependencies, `--standalone` plugins and rendering there are untested (the
  skill, README and extending guide say so).
- A plugin update that changes `kit.tgz` installs it from the new plugin version folder, a new origin, so
  a kit whose code asks for permissions asks each user to approve again (documented under "Company
  plugins"). Decide whether plugin-delivered kits should keep their approval across versions.
- `${CLAUDE_PLUGIN_ROOT}` in a company plugin's SKILL.md is untested with a real installed plugin; probe
  that Claude Code substitutes it (else the command becomes `file:/kit.tgz`).
- Kept `.tgz` copies: no test that `install` prefers the kept copy over a changed source; the file is
  hashed several times per add; a redundant test step in the kept-copy tests.
- The Node 26 message suffix is a literal in two places; its assertions only run on Node < 26.
- `kit pack --plugin`: standalone mode is inferred from the missing druckform dependency; `--dir` is
  ignored with `--plugin`; no CLI test for `kit new --plugin`, no marketplace.json validation test.
- `DRUCKFORM_TEMPLATES_DIR`: top-level `--help`/`--version` skip the refusal; about 20 tests still
  delete the variable (no-ops now); one relay test cannot fail; SDK callers ignore the variable
  silently; document `druck new component` outside a project writing to `<cwd>/templates`.
- `kit list` still labels test-only folder kits `source: "bundled"` while the SDK doc comment no longer
  names it; two tests restore `DRUCKFORM_HOME` by assignment; stale `kits/**` coverage exclude in
  vitest.config.ts; `addConsultingKit` spies on console and could remove a test's own spies; a weaker
  path assertion in sandbox-equivalence; no test for the "inside druckform's own folder" guard.
- Unpacking now refuses pre-POSIX (v7) tar archives without a ustar header; mention it in the kit docs.
- No standalone test for "extract only the checked bytes" (the format check now refuses every input
  that would reach it).
- Docs: the release-order rule lives only in `.github/workflows/README.md` (link it from the extending
  guide); one overlong README line; the authoring skill's TS-bundling note is stale against §4.2 of the
  extending guide; consulting param tables now live only in the kit README (check before release).
- Consulting kit repo: its YAML tests reimplement the substitution instead of rendering; vendor tgz name
  fixed to 0.7.0 (the branch CI breaks once `kits` reports 0.8.0 before 0.8 is on npm); the packed
  manifest keeps the `file:vendor` devDependency.
- Flaky under full-suite load: tests/unit/reference-types.test.ts (beforeAll timeout, both Node
  versions).

## Rendering in claude.ai chat

Probed on 2026-12-31 with an uploaded skill. In the chat sandbox (Linux x86_64, root, Node 22, no
Tectonic, Docker client without daemon) druckform installs from a bundled tarball, kits can be added,
Node 26 installs from npm (`node@26`) and the Tectonic binary downloads from its GitHub release. Rendering
fails because the sandbox's proxy blocks `relay.fullyjustified.net`, `data1.fullyjustified.net` and
`drop-sh.fullyjustified.net`, where Tectonic gets its LaTeX packages (`nodejs.org` is blocked too, but not
needed). Until then the docs scope claude.ai chat as "write and lint the Markdown; render elsewhere".

- Option: publish the LaTeX packages druckform's templates need (the set the Docker image prewarms) on npm
  or as a GitHub release asset, have the skill unpack it into Tectonic's cache and render offline
  (`--only-cached`). Kits with extra LaTeX packages would need theirs bundled too.
- Cheaper check first: allow the three hosts in claude.ai Settings > Capabilities and re-run the probe to
  confirm the rest works end to end.
- Also: when no Docker daemon is running, render errors should not suggest `--engine docker`.

## Older features (on `main`)

- Code highlighting: inline code in link text is coloured; `::code{}` without `src` dumps the zod
  error; silent group typos (`python{highlight=3}`, `{numbers sart=3}`); `attrs` required in the
  codeblock element type; `src` outside Docker-mounted folders undocumented.
- Glossary: a second `::glossary` misreads a headword containing `]`; empty headwords accepted;
  `:term[[x](url)]` nests links; headwords differing only in spacing overwrite each other;
  `glossary: []` gives no warning; glossary files are read twice per render.
- Changelog: badly formed YAML crashes lint/render with a raw error; changelog warnings hidden when
  render stops on a changelog error; `preview-component changelog` renders an empty page.
- An image on its own line is indented and runs slightly past the right margin.
