# Follow-ups

Things found during the build and deliberately left for later. None of them blocked a merge.
Strike an item through (or delete it) when it is done. Items marked *(check)* may already have been
fixed by a later step and need a quick look first.

## Agreed for right after the kits release

- Move the TS loader's temporary `.mjs` files out of component folders: resolve bare imports at
  bundle time, one temp folder per run.
- Delete the leftover `.druckform-tmp-*.mjs` files in `packages/druckform/templates/base/components/`.
- PlantUML `skinRef` has no effect (`!include` comes before `@startuml`). Fix on `main`.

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
  and `render`; `druck new template --name base` prints a stack trace; line numbers in table cells
  can be slightly off.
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
