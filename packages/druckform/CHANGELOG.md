# @druckform/core

## 0.9.0

### Minor Changes

- 952fafa: Templates can change the letterhead, the footer or another part of a page layout without replacing the layout. A component with `form: part` draws the part, the page layout places it with `{{part.letterhead}}` or `element.parts.letterhead`, and a template that builds on this one redraws it with a file of the same name. `druck doctor` reports parts that are missing or never placed. `druck components --json` can list the new `form` `part`, and `contractVersion` is `4`.

### Patch Changes

- 47f57a1: The README and the packaged skills link to the new documentation pages on GitHub. The druckform skill
  names only the chart colours that work.
- 5c26706: A dollar sign directly before an apostrophe or a backtick, as in `5$'s`, no longer makes the text after it disappear from the PDF or the text before it appear twice. Two dollar signs in a row in code and raw LaTeX are kept, and raw LaTeX inside a YAML component is no longer searched for slots such as `{{fm.title}}`.
- 5fd2f31: Errors from LaTeX name the right line of the document when the mistake is inside a component or a `:::raw` block. Messages with umlauts and other special characters are readable and appear once.
- d6769ab: The Docker image includes the sans serif font Latin Modern Sans, so documents that use it render without internet.
- 47f57a1: The Docker image uses the MIT edition of PlantUML.

## 0.8.0

### Minor Changes

- 93ec998: Kits can now be installed from npm, a git repository, a packed `.tgz` file or a folder with `druck kit add`, removed with `druck kit remove`, and restored after a clone with `druck kit install`. A project lists its kits under `kits:` in `druckform.yaml` and pins them in `druckform.lock`, which belongs in version control (outside a project: `~/.druckform/kits.yaml` and `kits.lock`); installed kits are kept read-only in `~/.druckform/kits/`, and a render never downloads anything. A kit declares the druckform versions it supports and its permissions in `package.json`; each user approves those permissions once per kit name and origin, and is asked again only when a new version wants more. Docker renders mount the installed kits and pass the approved kit variables.
- 93ec998: Kits can now be kept up to date and shared more easily. `druck kit outdated` and `druck kit update` bring installed kits to newer versions, projects can reference kits from your own user-wide list with `user`, and kits can list LaTeX packages in `druckform.latex` that druckform prepares in a local Docker image. Kit authors get `druck kit new`, `check` and `pack` (also for shipping a kit inside a skill), and `druck kit prune` cleans up unused cached kits.
- 93ec998: Projects: a folder with a `druckform.yaml` sets the template and the style for the
  documents in it, and holds your own templates and components:

  ```yaml
  template: acme # for documents that name none
  style: brand.yaml # relative to druckform.yaml
  ```

  - Templates go into `templates/<name>/`. They no longer need `DRUCKFORM_TEMPLATES_DIR`,
    which still works. For equal names the project wins.
  - Components in `components/` work in every document of the project, with any template and
    without `use:`.
  - `druck lint` and `druck render` look for `druckform.yaml` in the document's folder and
    above it, print `project: <path>` and have it as `project` in their JSON. Commands
    without a document start in the current folder.
  - `druck new template` writes to the project's `templates/`. `druck new component` needs no
    `--template` in a project and then writes to its `components/`.
  - All of this also works when the render runs in Docker.

  TypeScript components of a project run when a document in it is linted or rendered. Check a
  folder from someone else before you use it.

  Short commands: `druck render offer.md` writes `offer.pdf` next to the document, and
  `druck lint offer.md` checks it. `--in` and `--out` still work, and `--out` creates missing
  folders.

  **Breaking changes**

  - **`--assets` defaults to the document's folder** instead of the current one. Pass
    `--assets .` for the old behaviour.
  - **A document without a template renders with `base`** instead of failing.
  - **A `druckform.yaml` that already exists for another purpose is read**, also in a folder
    above the document. Rename it if druckform reports unknown keys.
  - **`render` no longer writes `<name>.log`.** Only when LaTeX fails, the log is written, to
    `<name>.druck.log` next to where the PDF would be. The JSON has its path as `log`.

  **Fixes**

  - A missing document, a failed diagram, a missing diagram tool and a missing Tectonic are
    reported as normal findings, with valid JSON under `--json`. Before, they ended in a stack
    trace.
  - With `--json`, console output of components goes to stderr, so it no longer mixes with the
    JSON.
  - Only the PDF is written to the output folder: no `document.pdf`, `document.log` or
    `<name>.log`, which could replace files of yours. If the PDF's path is a link, the link is
    replaced and the file behind it stays as it is.
  - An `--out` that leads to the document, also through a link, or that names a folder is an
    error.
  - Errors of `druck new` come without a stack trace. In a project, `druck new component`
    refuses the name of a component of `base`.

- 93ec998: Code components from a project, from a kit you add, or from `DRUCKFORM_TEMPLATES_DIR` run
  in a restricted Node process, one per owner, with Node's permission model. The process can
  read its own folder and nothing else, unless the owner declares more:

  ```yaml
  # druckform.yaml
  permissions:
    network: true
    readProject: true
    writeProject: true
    programs: true
    env: [EXCHANGE_API_KEY]
  ```

  A kit declares the same keys in `package.json` under `druckform.permissions`. Components
  see what they may use in `ctx.permissions`. `druck render` and `druck preview-component`
  use a project's permissions only after you approve them: they ask in a terminal, and
  otherwise point to the new `druck approve`, which needs a terminal. Approvals are stored in
  `~/.druckform/approvals.yaml`. `lint`, `doctor`, `components` and `templates` run project
  code with no permissions; `doctor` notes permissions that are not approved yet, without
  failing. A call that takes longer than 30 s stops the process; the heap is
  capped at 512 MB. Bundled templates and kits run as before.

  Kits with code need Node 26. Everything else needs Node 22.13 or later (`engines` is now
  `>=22.13`). On Node 22 and 24 project code also runs restricted, but the network is not
  blocked there. The Docker image now uses Node 26 (`node:26-trixie-slim`). When the CLI
  relays to Docker, it checks the approval on your machine, mounts your approvals file
  read-only and passes the approved `env` variables.

  **Upgrading**

  - Project components that read files, use the network or read environment variables stop
    working until `druckform.yaml` declares the permission and you run `druck approve`.
  - Project components that import npm packages from outside the project folder (for example
    a `node_modules` above it) stop working; the error names the package. Install the package
    in the project, or copy the code into it.
  - Components in `DRUCKFORM_TEMPLATES_DIR` lose every permission. Move them into a project
    if they need one.
  - Bundled components are unchanged.

- 93ec998: druckform ships no kit. The consulting kit lives in its own repository and is installed like
  any other kit; company kits can be handed out as Claude Code plugins.

  Removed, and what to use instead:

  - The bundled `@druckform/consulting-kit` and `template: consulting`. `template: consulting` is
    now an unknown template. Install the kit and name it in the document:

    ```bash
    druck kit add @druckform/consulting-kit      # in a project; -g for all your documents
    ```

    ```yaml
    template: base
    use: [consulting]
    ```

    Its `finding` component is code: it renders locally only on Node 26 or later, otherwise with
    `--engine docker`. `druck kit list` no longer shows a "bundled" kit. The consulting examples
    moved from the examples gallery to the kit's README.

  - `DRUCKFORM_TEMPLATES_DIR`. While it is set, every command fails with a message that says what
    to do: put the templates into a project's `templates/` folder, or make them a kit
    (`druck kit new <name>`, move the templates into its `templates/` folder, then
    `druck kit add -g file:<kit folder>`). The Docker image no longer sets it.
  - `druck new template` outside a project. It now fails and says to run it in a project or to
    create a kit. `druck new component --template <t>` outside a project writes into
    `./templates/<t>/components/`, the layout of a kit folder.

  New:

  - `druck kit new <name> --plugin [--standalone]` creates a Claude Code plugin around a kit, and
    `druck kit pack --plugin <dir>` packs it to `<dir>/kit.tgz` and sets the plugin's version to
    the kit's. The plugin depends on the druckform plugin; `--standalone` carries druckform's
    skill instead.
  - druckform keeps a copy of every added `.tgz` kit in `~/.druckform/tarballs/`. `kit install`
    uses it when the file is gone, and adding a `.tgz` whose content is already installed does
    nothing and asks for no approval, whatever its path. `druck kit prune` removes copies no
    lockfile needs.
  - The "needs Node 26" error and warning end with
    `Upgrade to Node 26, or render with --engine docker.`

- 7af93af: Kits: a document adds components to any template with `use:` in its frontmatter. The
  `consulting` components are the first kit, so findings now work with every template:

  ```yaml
  template: report
  use: [consulting]
  ```

  - With a prefix (`use: [{ kit: consulting, prefix: audit }]`) the components are
    `:::audit-finding` and so on. This settles a clash between two kits.
  - `druck kit list` shows the available kits. `druck components`, `druck doctor` and
    `druck preview-component` take `--use consulting`.
  - A template redraws a kit's component, or changes its defaults, under `overrides:` in
    `template.yaml`.
  - The error for an unknown component names the kit that has it.

  Only kits that come with druckform can be used so far.

  Reference types: a component declares what `:ref{kind=…}` calls it, with `meta.ref` and
  `ctx.label(id)` in TypeScript or `ref:` and `{{label}}` in YAML. Before, the list was
  fixed in `base`. An unknown `kind` is an error that lists the valid ones.
  `druck components --json` shows a component's type (`ref`) and kit (`kit`).

  `druck doctor` reports more than before: overrides that no longer accept everything the
  original component accepts, such as a missing param or value. A template that passed may
  now have findings.

  `template: consulting` is deprecated. It still works and the output is the same, but it
  gives a warning. `druck lint --strict` therefore fails for such documents, and for
  documents whose template extends `consulting`. Use `template: base` and
  `use: [consulting]` in the document instead, and let your own template extend `base`.

  **Breaking changes**

  - **`use` is a reserved frontmatter key.** A document that used it for something else fails
    with "Kit '…' is not available", and a template that declares a field `use` is an error.
    Rename the field in both.
  - **Every template extends `base`**, directly or through another template. Add
    `extends: base` to a template without `extends`. `druck new template` now writes it.
  - **Components of `base` can't be removed.** `<name>: null` on one is an error; redraw
    the component instead. Other inherited components can still be removed.
  - **A user template can't be named `base`.**
  - **A template that extends `consulting` can't replace, refine or remove (`null`) its
    components under `components:` or with a file in `components/`.** Move replacements and
    new defaults to `overrides: { consulting: { finding: { source: … } } }`. In the moved file,
    write the label with `ctx.label(id)` (in YAML `\label{{{label}}}`) instead of a fixed
    `\label{finding:…}`, which breaks `:ref` when the document gives the kit a prefix.
    Removing a component of a kit isn't possible.
  - **`:ref{kind=x}` works only when an active component declares the type `x`**, or for
    `fig`, `tab` and `section`. Two kinds of templates need a change:

    - A component of your own with a fixed label, e.g. `\label{finding:…}`: declare the type
      with `meta.ref: "finding"` (in YAML `ref: finding`) and write the label with
      `ctx.label(id)` (in YAML `\label{{{label}}}`, built from the param `id`).
    - A `ref` component of your own with a longer `kind` list, as the guide used to advise:
      do the same for the components it refers to, then remove your `ref`.

    If your `ref` only looks different, you can keep it, but `druck doctor` rejects the old
    list: declare `kind` as `z.string().default("fig")` and throw an error when
    `ctx.refTypes` doesn't include it.

  - **Component contract version 3.** `RenderCtx` has two new required fields, `label` and
    `refTypes`. Only code that builds its own `RenderCtx`, such as a component test, has to
    add them.
  - **`druck render` reports unknown components like `druck lint`**: all at once, with the
    component's name as `component`, and without "at line N" in the text. The line is in
    the finding's `line` field.

  **Fixes**

  - Inline components and `block:*` overrides get the folder of their own template in
    `ctx.templateDir` and `ctx.asset`. Before, it was the folder of the template with the
    `document` shell.
  - `druck lint` reports unknown inline components and invalid params of inline components.
    Before, only `druck render` failed on them.
  - The LaTeX preambles of components always come in the same order.
  - Slots of YAML components can have spaces: `{{ title }}`. Before, `druck doctor` accepted
    them, but the PDF showed the slot's name.

- 93ec998: LaTeX is contained in the Docker image. There, Tectonic runs under Landlock: it can read
  only the system folders and the files the render uses, and write only to its work folder
  and its package cache.
  Raw LaTeX that opens other files, such as `\input` of a file next to the document, fails in
  the image. Renders without Docker, on your own toolchain, are not contained. The image now
  uses Debian 13 (trixie), whose `setpriv` supports Landlock.
  The Docker host needs Linux 5.13 or later with Landlock enabled. Templates that pass LaTeX
  paths built from `ctx.templateDir` (for `\input`, a `.sty`, or fontspec `Path=`) must use
  `ctx.asset` instead, which also takes a folder.
- 649d10e: Update zod to 4, including the `z` that `@druckform/core` re-exports. Components that
  use plain objects, strings, enums, defaults and optionals need no change; a custom
  component that uses an API zod 4 removed (for example `z.record()` with one argument)
  has to be migrated. All components now share one copy of zod instead of each inlining
  its own. In `druck components --json`, repeated param types are written out in place
  instead of as `$ref`s that pointed nowhere.

### Patch Changes

- 4ee8c99: Update js-yaml to 5. Frontmatter reads as before: only plain `true`/`false` and empty
  values are typed, everything else stays the string as written. An empty or
  comment-only YAML source (frontmatter block, style, glossary) still counts as empty.
  Template, component and style files are now read with the YAML 1.2 core schema: a date
  such as `2026-01-01` stays a string, and merge keys (`<<:`) are no longer expanded.
- 2040bfe: Update markdown-it to 15, which fixes several inputs that took quadratic time to parse.
  Documents render as before: bare domains such as `www.example.com` are still turned into
  links. New: URLs with an IPv6 address (`http://[::1]/`) are linked as well, and a link
  without markup ends at a `…`.

## 0.7.0

### Minor Changes

- 7c0d011: Code highlighting: fenced code blocks are coloured by their language (highlight.js
  names and aliases such as `python`/`py`, `bash`/`sh`, `yaml`/`yml`, `dockerfile`,
  `diff`). An optional `{…}` group after the language marks lines
  (`{highlight="3,5-7"}`: a light band and a bold line number), turns line numbers on
  or off (`numbers`) and sets the first number (`start=10`).

  `::code{src="deploy/nginx.conf" lines="10-40" highlight="12"}` includes code from a
  file, relative to the file that contains it, with the file's own line numbers and the
  language from its name (or `lang=`). Inline code takes a language with
  `` `kubectl get pods`{.sh} ``.

  Long lines wrap (also without spaces), tabs are kept, and blocks break across pages.
  Colours come from the optional style tokens `codeKeyword`, `codeString`,
  `codeComment`, `codeNumber`, `codeFunction`, `codeType`, `codeMeta`, `codeVariable`,
  `codeAdded`, `codeRemoved` and `codeHighlight` (the band; otherwise a tint of
  `accent`), with a print-friendly fallback. Lint and render check line numbers, ranges,
  files and attributes with file and line, and warn about unknown languages.

  The `codeblock` element gains `highlighted`, `lang` and `attrs`; overrides that read
  only `code` and `language` keep working (the engine defines every code macro, so inline
  code and `::code` compile under them too). Inline code in running text is now
  `\druckInlineCode{…}` (by default `\texttt`), so a template can restyle it.

  **Breaking changes**

  - Base code blocks are typeset with `fvextra` instead of `listings`. A template or
    style that configures `\lstset` for code blocks no longer affects them.
  - `code` is now a base component. A template that defines its own `code` replaces it.
  - A `{…}` group after the language on a fence line is read as attributes. Before, it
    was ignored, so this only matters for documents that already wrote `{…}` there.

### Patch Changes

- ff0b46e: Container directives accept fences of three or more colons, as in remark-directive:
  a closing line needs at least as many colons as its opener, so `::::landscape` around
  a `:::figure` … `:::` block now nests. Before, a fence with more than three colons was
  left as plain text without a finding.

  - A container still open at the end of its file is a warning in `druck render` and an
    error in `druck lint`.
  - A closing fence with no open container stays as text and is a warning. Before, it
    ended the document there and the rest was dropped.
  - `:::raw` blocks follow the same rule, so a longer fence (`::::raw`) can hold a `:::` line.

## 0.6.0

### Minor Changes

- 5d42c0b: Charts: `:::chart{type=...}` draws bar (grouped, stacked, horizontal), line, pie and
  donut, scatter, radar, waterfall and risk-matrix charts with LaTeX (pgfplots), so they
  use the document's font and the style's colours. The data is a Markdown table in the
  block, a ` ```csv ` code block in the block, or a CSV file named with
  `src="data.csv"`. With a `caption` the chart is a numbered figure that `:ref` can point
  to; `show-data` also prints the data as a table. Lint and render check the data first
  and name the file, line and column of a value that is not a number.

  New frontmatter `numberformat: comma|point` sets the decimal separator of chart data
  and printed chart numbers; without it the document language decides (`comma` for
  `de`, `fr`, `es`, `it`, `nl`). A chart's own `numberformat` attribute changes only
  how that chart's data is read, for data exported with the other separator. Words the charts write or recognise (risk-matrix axis
  titles and key, the waterfall `total` row) follow the document language.

  Series colours come from the optional style tokens `chart1`…`chart8` (waterfall:
  `chartUp`, `chartDown`, `chartTotal`; risk matrix: `riskLow`, `riskMid`, `riskHigh`),
  with a colour-blind-safe built-in palette as fallback.

  **Breaking changes**

  - **Component contract version 2.** The 4th `render` argument of `chart`, its aliases
    and template overrides of `chart` is a `ChartData` payload. A template that already
    defines a component named `chart` must make it a TypeScript component with
    `meta.chartData: true`, or rename it; a declarative `chart` is a lint and render
    error.
  - **`numberformat` is a reserved frontmatter key.** A document that used it for its
    own purposes gets an error unless the value is `comma` or `point`.

- 2defe8e: Figures stay within their section: captioned figures and charts never float past the
  next level-1 heading. The engine emits `\druckSectionBarrier` (a `\FloatBarrier` from
  `placeins`, a no-op inside boxes) before every level-1 heading; a template that wants
  figures to float freely redefines it as empty.

  Links no longer print a red box in the PDF (`\hypersetup{hidelinks}`); they still work.
  A document shell can colour them with `\hypersetup{colorlinks,...}`.

## 0.5.1

### Patch Changes

- 6ce8c39: A `:::landscape` block at the top level of an included file no longer fails with
  "landscape must be at the top level of the document (it is inside 'include')". An
  include now counts as top level for that check, as it already did for rendering;
  a landscape nested inside a component in the included file is still an error.

## 0.5.0

### Minor Changes

- a8080de: **This release has breaking changes.** Read these before upgrading. Each line
  names the entry below whose **Breaking changes** section has the details:

  - **Component aliases / `ctx.color()`:** `RenderCtx` needs `color(name)`; aliases resolve against the final component in the template chain; re-declaring an alias merges its defaults over the inherited ones.
  - **Version history / PDF metadata:** frontmatter scalars are kept as written (`version: 1.0` stays `"1.0"`); `True`/`FALSE` normalise to `"true"`/`"false"`; plain lists appear in `ctx.frontmatter`; `changelog` is a reserved frontmatter key; explicit YAML tags (`!!int`) and merge keys (`<<:`) are no longer supported.
  - **Headings and links between files:** `.md` links to included files become internal links; a trailing `{#id}` on a heading is consumed; `RenderCtx` needs `resolveSection`; templates overriding `block:heading` must emit `\label{element.id}`.
  - **Glossary:** `glossary` is a reserved frontmatter key; inline directive content matches brackets by balance; `RenderCtx` needs `glossary`.
  - **Landscape pages / breaking tables:** base tables are `xltabular` and break across pages (every table's LaTeX changes); tables inside boxes or at the start of a list item keep the old non-breaking output.
  - **Multi-file documents:** HTML comments are removed; `include` is a reserved directive name; `druck lint` no longer fails on warnings alone; `Finding` gains `file` and text output shows `file:line`; a line with only `![[note]]` or `![](x.md)` is an include, and a missing target fails the render.
  - **MCP removal:** `druck mcp`, the `druckform-mcp` binary in the Docker image, `DRUCKFORM_JOBS_DIR` and `/work/jobs` are gone.
  - **Table captions / language:** a `{...}` paragraph directly after a table is consumed as table attributes; the `block:table` payload gains a required `attrs`.
  - **Client and internal versions:** the default profile is `client` (internal content, drafts and todos hidden; `druck lint` fails on open todos); `internal` and `draft` are reserved directive names; `audience` and `draft` are engine attributes on every directive; invalid `audience` values (in documents or template defaults) are errors; an unclosed code fence is a lint error; `RenderCtx` needs `profile` and `includeDrafts`; `composeDocument` takes a trailing `visibility`; `todo` and `todo-summary` are engine-managed; directive lines inside fenced code are no longer parsed.

- 5896f4f: Component aliases follow an overridden parent, and components get `ctx.color()`
  for bare colour names.

  **Breaking changes**

  - **`RenderCtx` has a new required member `color(name)`.** Code that builds its
    own `RenderCtx` object (custom harnesses, test helpers calling `def.render`
    directly) must add it, e.g. `color: (n) => "druck" + n[0].toUpperCase() + n.slice(1)`.
    Components themselves need no change.
  - **Aliases now resolve against the final component in the template chain.**
    `note`, `tip`, `warning`, `danger` and `infobox` (all `extends: base.callout`)
    render with a child template's `callout` once the child overrides it. Before,
    they kept rendering with `base`'s callout. A template that overrode `callout`
    and relied on the aliases staying on the old implementation must now give
    those aliases their own `source:`. The same applies to a child that only
    refines `callout`'s defaults (`callout: { extends: base.callout, defaults: … }`):
    those defaults now reach the aliases too, under each alias's own defaults.
  - **Re-declaring an alias merges its defaults over the inherited alias's.**
    A child entry `note: { extends: base.callout, defaults: { accent: warning } }`
    now yields `{ variant: info, accent: warning }`; before, the inherited
    `variant: info` was dropped. A re-declared alias without its own
    `description`/`example` keeps the inherited alias's, not the target's.
    (Pointing an alias at a _different_ target still starts fresh, as before.)

  **New**

  - Child templates that override a component no longer need to re-declare its
    aliases. Removing a component (`callout: null`) removes only its name: aliases
    that point at it keep the implementation they resolved to at that point. Same-name refinements (`infobox: extends base.infobox`) keep
    following the overridden target too.
  - `ctx.color("accent")` returns the bare xcolor name `druckAccent` for
    tcolorbox keys, `\rowcolor`, `\arrayrulecolor` and mixes like `druckAccent!20`.
    It throws on a name that is not a colour token of the style, so a typo fails
    with a clear message instead of a LaTeX "undefined color" error.
    `druck doctor` counts `ctx.color("x")` as a use of token `x`.
  - Declarative components accept `type: color` params, which substitute
    `ctx.color(...)` the way `type: token` params substitute `ctx.token(...)`.

- ded8e4d: Documents can carry a version history from the frontmatter and set the PDF's
  document properties.

  **Breaking changes**

  - **Frontmatter scalars are kept exactly as written.** `version: 1.0` is now
    `"1.0"` (it used to be `"1"`), numbers keep their written form, and an
    unquoted date such as `2026-12-11` is kept (it used to be dropped).
  - **`True` and `TRUE` normalise to `"true"`, `False` and `FALSE` to `"false"`.**
    Only plain (unquoted) values are normalised; quoted values stay verbatim.
  - **A list of plain values under any key now appears in `ctx.frontmatter`**,
    joined with `, ` (`author: [a, b]` reads as `a, b`). It used to be dropped.
  - **`changelog` is now a reserved frontmatter key**, checked in every template:
    a value that is not a list of entries is an error in lint and stops render.
  - **Explicit YAML tags** (for example `!!int`, `!!str`) in frontmatter are no
    longer supported, and merge keys (`<<: *anchor`) no longer merge.

  **New**

  - `::changelog` renders the frontmatter `changelog:` list (`version`, `date`,
    `change`, optional `author`) as a table. Headings follow `lang` and can be
    overridden with params. It breaks across pages with a repeated header and
    stays on one page inside a box. `druck lint` and render report a malformed
    list.
  - PDF title, author, subject, keywords and language are set from the
    frontmatter `title`, `author`, `subtitle`, `keywords` and `lang` for every
    template. A template's own `\hypersetup` overrides them.
  - `ctx.frontmatterData` gives components the structured frontmatter (lists and
    nested maps), typed `FrontmatterValue` and exported from `@druckform/core`.
    `ctx.frontmatter` keeps its type.

- e8e07c7: Headings get ids, Markdown links between included files become internal links,
  and `:ref{kind=section}` refers to a section by number or title.

  **Breaking changes**

  - **`.md` links to included files become internal links.** Links that resolve
    to an included file or heading are now cross-references; internal links that
    cannot be resolved render as plain text with a warning instead of a dead
    `\href`. Same-file `[t](#anchor)` links (previously `\href{\#anchor}`) now
    become internal links or plain text. URLs with a scheme and other relative
    links are unchanged.
  - **A trailing `{#id}` on a heading is consumed as its id.** It is removed from
    the heading text.
  - **`RenderCtx` gains a required `resolveSection`.** Code that builds its own
    `RenderCtx` must add it.
  - **Templates overriding `block:heading` must emit `\label{element.id}`.**
    `druck doctor` warns when a TS/JS override never reads `element.id`.

  **New**

  - Heading ids: explicit `{#id}` or a GitHub-style slug, unique per file, with a
    LaTeX label on every heading. Headings hidden by the profile are not targets.
  - Links `[t](file.md)`, `[t](file.md#id)` and `[t](#id)`; the anchor may be the
    heading text (Obsidian style).
  - Frontmatter `xref-page: "true"` adds ` (p. N)` after internal links; the
    prefix is the `\druckPageRefText` macro (default `p.`), which templates can
    `\renewcommand`.
  - `:ref[target]{kind=section}` prints the section number, `show=title` the
    title.
  - Link warnings in `druck lint` and render: file not included, unknown anchor,
    target hidden in profile, no heading to link to, unresolved section
    reference, duplicate heading id.
  - `RenderCtx.directiveContent` exposes the raw `[content]` of the inline
    directive being rendered.

- 30e7651: Documents can define terms in YAML files, mark their uses, and print a
  generated glossary.

  **Breaking changes**

  - **`glossary` is now a reserved frontmatter key**, checked in every template.
    A custom template that used `glossary` for something else must rename the key.
  - **Inline directive content now matches brackets by balance.**
    `:badge[a [b] c]` takes `a [b] c` as its content (it used to end at the first
    `]`). Inline directives inside link text now work; they used to fail to parse.
  - **`RenderCtx` gains a required `glossary` field.** Code that builds a
    `RenderCtx` itself (for example component tests) must add
    `glossary: emptyGlossaryView()`.

  **New**

  - `:term[API]` (optionally `{key=...}`) marks a glossary term: the first use is
    italic, and every use links to the entry when the document has a `::glossary`.
    It stays plain in headings, table headers, table captions and link text.
  - `::glossary` prints the sorted terms with their definitions from the
    frontmatter `glossary:` files; `pages=true` adds the page of each first use.
    `druck lint` and render report missing files, bad YAML, overrides and
    undefined terms.
  - `ctx.glossary` (`GlossaryView`, `GlossaryEntry`) and `ctx.plainContext` give
    components access to the glossary; `ctx.glossary.keyOf(content, key?)` gives
    a term's headword, and `emptyGlossaryView()` is exported from `@druckform/core`.
  - The Docker relay mounts the directories of the glossary files.

- 0802f67: Landscape pages through a new `:::landscape` container, and tables that break
  across pages.

  **Breaking changes**

  - **Base tables are now `xltabular` and break across pages.** Every table's
    LaTeX output changes. A table is no longer part of the surrounding paragraph,
    so it is no longer indented. The space around it is `\medskipamount`. A
    captioned table is no longer kept on one page: its caption stays with the
    first rows, and the header row repeats.
  - **Inside a box (pull quote, figure, minipage) a table keeps the previous
    non-breaking output, and so does a table that starts a list item, which keeps
    its bullet or number beside it.**
  - **Templates that override `block:table` are unaffected.**

  **New**

  - `:::landscape` container: each block starts and ends on a new page, content
    can run over several landscape pages, and images, diagrams and tables size to
    the landscape page.
  - `\druckLandscapeHook`, empty in the engine core, runs right after
    `\begin{landscape}`. Templates redefine it with `\renewcommand`, for example
    `\renewcommand{\druckLandscapeHook}{\thispagestyle{empty}}`.
  - `druck lint` and render report a `:::landscape` nested inside another
    component as an error.

- 13cc990: Documents can be split across several Markdown files with `::include`, and
  findings now say which file they come from.

  **Breaking changes**

  - **HTML comments are removed instead of rendered.** `<!-- ... -->` in a
    document no longer reaches the output. Comments inside fenced code, inline
    code and `:::raw` bodies are kept.
  - **`include` is a reserved directive name**, like `raw`. A template component
    named `include` can no longer be invoked from a document.
  - **`druck lint` no longer fails on warnings alone.** It exits non-zero only
    for findings with severity `error`. Use the new `--strict` flag to keep the
    old behaviour.
  - **`Finding` gains an optional `file`, and text output shows `file:line`.**
    Findings are formatted `component file:line: message` when `file` is set.
    Tools that parse the text output should read `--json` instead.
  - **A line consisting only of `![[Some note]]` or `![](x.md)` is now an
    include.** It used to render as literal text or an image. A missing target
    now fails the render ("include: ... not found"). Put other text on the same
    line, or place the embed in a fenced block, to keep it literal.

  **New**

  - `::include[path]{shift=N}` pulls another Markdown file into the document.
    Paths are relative to the including file, `shift` raises heading levels,
    includes nest, and cycles, missing files and excessive depth are reported as
    errors with file and line. Only the root file's frontmatter is used.
  - Obsidian embeds `![[name]]` and `![](name.md)` on a line of their own act as
    includes. `![[name|alias]]`, `![[name#heading]]`, embeds sharing a line with
    other text and embeds inside fenced code stay plain text.
  - An unterminated `<!--` keeps its text and now produces a warning.
  - Parse-time warnings (ignored frontmatter in an included file, a file included
    twice, unshiftable setext headings) appear in `druck lint` findings and in a
    new `warnings` array of the render contract.
  - LaTeX errors map back to the right file and line in included files.

- 8d6842f: The MCP server is removed; use the `druck` CLI and the Claude Code skill.

  **Breaking changes**

  - The MCP server is discontinued. `druck mcp` is removed; the `druckform-mcp`
    binary is no longer in the Docker image, and `DRUCKFORM_JOBS_DIR` and
    `/work/jobs` are gone. Use the `druck` CLI (and the Claude Code skill)
    instead. `@druckform/mcp` will not get further releases.

- b57e89b: Tables get captions, ids, column widths and styles; documents get a language
  and per-section numbering for figures and tables.

  **Breaking changes**

  - **A `{...}` paragraph directly after a table is now table attributes.** It is
    consumed (parsed as `caption`, `#id`, `widths`, classes) and no longer
    printed. Only the first such paragraph is consumed; a `{...}` paragraph
    anywhere else stays ordinary text.
  - **The `block:table` element payload gains a required `attrs`**
    (`{ caption?, id?, widths?, classes }`). Overrides that ignore it keep
    working and render no caption. Code that builds its own table `BlockElement`
    must add it.

  **New**

  - Table attribute line `{caption="..." #id widths="1,3" .compact .numeric}`
    after a table (blank line between). Base renders the caption above the table
    (`\captionof{table}`, kept together with the table), labels it `tab:<id>`,
    turns `widths` into relative column widths, and supports `.compact` and
    `.numeric` (right-aligns numeric columns). Adds the `capt-of` package to
    `block:table`.
  - `:ref[id]{kind=tab}` refers to a captioned table by number.
  - `::list-of-figures` and `::list-of-tables` leaf components.
  - Frontmatter `lang` (`en`, `de`, `fr`, `es`, `it`, `nl`) switches LaTeX's
    generated labels and hyphenation through babel (shorthands off, so quote
    characters print as typed). Unknown values are an error.
    A template that loads babel or polyglossia itself conflicts with it.
  - Frontmatter `figure-numbering: section` numbers figures and tables per
    level-1 section (`2.1`, `A.1` in an appendix); default `global` is unchanged.
  - Frontmatter `table-numeric-align: "true"` applies `.numeric` to every table.
  - `druck lint` and render report: `widths` count mismatch or non-positive
    values, a table `#id` without caption, unknown table attributes, unresolved
    `kind=tab` references, unknown `lang`, invalid `figure-numbering`.

- 08bf20b: Documents can be rendered as a client or an internal version from one source,
  with todos, draft content and a draft watermark.

  **Breaking changes**

  - **The default profile is `client`.** `:todo`, `:::internal`, `audience=internal`
    content and drafts are hidden unless requested, and `druck lint` fails on open
    todos by default. Use `--profile internal` (or frontmatter `profile: internal`)
    while writing, or `--allow-todos` to turn the todo check off.
  - **`internal` and `draft` are reserved directive names**, like `raw` and
    `include`. Templates cannot define components with those names.
  - **`audience` and `draft` are engine attributes on every directive.** A component
    param with either name no longer reaches the component; `druck doctor` reports
    an error.
  - **An invalid `audience` value is an error** in `render` and `lint`. Only
    `internal`, `client` and `all` are accepted.
  - **An invalid `audience` in a template's component defaults is an error** in
    `render` and `lint` (it used to be reported only by `druck doctor`).
  - **An unclosed code fence is a lint error and a render warning.** It keeps every
    directive after it literal, including `:::internal` blocks.
  - **`RenderCtx` gains required `profile` and `includeDrafts`.** Code that builds
    its own `RenderCtx` must add them.
  - **`composeDocument` takes an optional trailing `visibility` argument** (default
    `client`, drafts hidden). Callers must pre-filter the tree with `filterVisible`.
  - **`todo` and `todo-summary` are engine-managed.** A template's own `todo`
    component, or an alias of it, is dropped in client renders in every form
    (inline, leaf, container), and its uses are lint errors in the client profile.
  - **Directive lines inside fenced code blocks are no longer parsed as
    directives.** A `:::` or `::name` line in a backtick or tilde fence stays literal
    text.

  **New**

  - `--profile client|internal` and `--include-drafts` on `render` and `lint`, with
    frontmatter `profile` and `drafts` as fallbacks. Render and lint print the
    effective profile and its source on stderr, and the JSON contracts carry
    `profile: { name, source, includeDrafts, draftsSource }`.
  - Marking content: `:::internal`, `:::draft{note="..."}`, and the attributes
    `audience=internal|client|all` and `draft` on any directive, including includes
    (which hide the whole file). Hidden content is removed before diagrams and
    LaTeX, so it leaves no text and no table-of-contents entry.
  - Alias `defaults` may set `audience` and `draft` (an always-internal alias such
    as `private: { extends: base.callout, defaults: { audience: internal } }`); the
    directive's own attributes win, and `druck doctor` reports an invalid
    `audience` in defaults.
  - `:todo[text]{who=name}` and `::todo-summary` (internal profile only), the
    `todo` colour token, the `\druckTodoBox{who}{text}` hook and
    `\druckTodoSummaryTitle` (default "Open items").
  - In the client profile, `druck lint` reports open todos and drafts as errors
    (`--allow-todos` turns the todo check off) and `druck render` reports them as
    warnings.
  - Frontmatter `watermark: "DRAFT"` stamps every page of an internal render. It
    uses the `watermark` colour token and the `\druckWatermarkMark{text}` hook.
    Templates with their own `document` shell must add it themselves.

### Patch Changes

- a2eb129: Malformed YAML in a document's frontmatter is now reported as a finding instead of crashing `druck lint` and `druck render`. The finding names the file and the source line: `frontmatter is not valid YAML: <reason>`. Render stops before LaTeX runs, and `--json` returns the usual error contract.

## 0.4.0

### Minor Changes

- 1c42fa1: Adds the `consulting` template for client-facing reports and assessments: `finding` (severity, id, title) with nested `impact` / `evidence` / `recommendation`, plus `exec-summary` and `appendix`.

  `::findings-summary` generates an index of every finding in the document, with page numbers, from the findings themselves — so the summary cannot drift from the detail. It is built on LaTeX's own list machinery and adds no new package.

  `ref` gains an optional `kind` (`fig` | `finding`, default `fig`), so `:ref[F-01]{kind=finding}` cross-references a finding. Existing `:ref[...]` calls are unchanged.

  Fixes `sanitizeLabelId` for ids containing `~`, `^` or `\`. Those three characters escape to words made of ordinary letters (`\textasciitilde{}` and friends), which survived the sanitiser on the referencing side but not the defining side, so `\label` and `\ref` disagreed and the reference rendered as a silent `??`. Affected `figure`/`ref` as well as the new `finding`.

### Patch Changes

- fdd3584: `druck doctor` no longer reports tokens that appear only inside comments. Its
  token scan is a plain regex over the component source, so a `ctx.token("...")`
  written in prose to explain something was reported as an undeclared token. Real
  calls are still detected; strings containing `//` no longer swallow the rest of
  the line.
- 2da6679: Raises the vitest timeout to 30s. Several integration tests transpile every
  component of every bundled template; they run in 1-3s alone but the parallel
  pool inflates that past the 5s default, so they failed sporadically and were
  treated as known flakes. No test asserts timing.

## 0.3.0

### Minor Changes

- be8f332: **Breaking (visual): documents now render A4 by default.** Bundled templates previously produced US Letter — nothing emitted `geometry`, so `\documentclass{article}`'s `letterpaper` default leaked through. Paper size and margins are now style tokens:

  ```yaml
  tokens:
    page:
      size: a4 # a4 | letter — default a4
      margin: "2.5cm"
  ```

  To keep the old output, set `size: letter`.

  `geometry` is now loaded (bare) by the engine core, and page setup is applied with `\geometry{…}`. A custom document shell that calls `\usepackage[…]{geometry}` will now hit LaTeX's "Option clash"; switch it to `\geometry{…}`. `druck doctor` reports this with the fix.

  Also adds an opt-in cover page, title block and table of contents, driven by the frontmatter fields `title`, `subtitle`, `author`, `date`, `cover` and `toc`.

- be8f332: Adds a shared prose component library to `base`, so every template inherits it: `callout` with the friendly aliases `note`/`tip`/`warning`/`danger` (and `infobox`, kept for compatibility), plus `figure`, `ref`, `pagebreak`, `pullquote`, `deflist`, `metadata`, `badge` and `footnote`. No new LaTeX packages are required.

  Fixes along the way:

  - `variant="danger"` rendered identically to `info`; each variant now maps to its own colour token.
  - `base` now declares `warning` and `danger` colours, so `report` no longer fails with `Missing required style token 'warning'` against a style that defines only `accent`.
  - `extends: <template>.<component>` now resolves the named component instead of ignoring the value and using the entry's key, so a component can be aliased under another name — and a typo'd target is an error rather than being silently ignored.
  - `druck components` reports the registration key rather than the implementation's `meta.name`, so aliases are discoverable.

### Patch Changes

- e0b5286: `druck lint` no longer rejects the documented `raw` escape hatch. `raw` is a reserved directive the renderer handles itself rather than a registered component, so lint reported `Unknown component 'raw'` on documents that rendered perfectly — which broke the author → lint → render loop for anything using `:::raw{format=latex}`. Lint now skips it, matching the composer. Conversely, invoking a renderer-internal name (`document`, `block:*`) as a directive is now a lint error, as it already was at render time.
- e0b5286: Mermaid diagrams now render in the Docker image. `mermaid-cli` (`mmdc`) was never installed in the image, so every document containing a ` ```mermaid ` fence failed — and because the CLI inside the container re-ran engine detection in `auto` mode, the missing tool surfaced as `druck: 'docker' not found` and exit 127 rather than naming Mermaid. Three fixes:

  - The image installs `@mermaid-js/mermaid-cli` (pinned), reusing the Chromium already present instead of downloading its own.
  - The Docker relay pins `DRUCK_ENGINE=local` inside the container, so a tool missing from the image reports that tool instead of attempting a second, impossible relay.
  - Mermaid renders pass Puppeteer `--no-sandbox --disable-dev-shm-usage`, which headless Chromium requires when running as root in a container.

- e0b5286: `style.yaml` now accepts the documented `{ name, options }` font form. `FontSpec` is `string | { name, options? }`, the compiler emits `\setmainfont{name}[options]` for the object form, and the extending guide documents it — but the validation schema only allowed a bare string, so `main: { name: "Noto Sans", options: "AutoFakeBold=2.2" }` failed to load with `/tokens/fonts/main must be string`.

  The same schema had drifted in the other direction too: `schemas/style-v1.json`, which editors read via the `yaml-language-server` comment in style files, was missing both the font object form and mermaid `themeVariables`, so authors saw spurious warnings on keys the CLI accepts. The two copies are now generated from one exported constant and a test asserts they stay identical.

## 0.2.4

### Patch Changes

- 85a5895: `--engine docker` (and `--engine auto`'s Docker fallback) now works on Apple Silicon. The published Docker image is built multi-arch (linux/amd64 + linux/arm64) instead of amd64-only, so it pulls and runs natively on arm64. Also adds `DRUCK_DOCKER_PLATFORM` to force the container platform (e.g. `linux/amd64`) when relaying to Docker.

## 0.2.3

### Patch Changes

- 78e6130: Ship the bundled templates in the published package. Previously `files` was `["dist"]`, so an npm install had no `base`/`report`/`examples` templates and `druck templates`/`render` found nothing to work with. `templates/` is now published alongside `dist/`, so rendering works from a plain `npm install -g @druckform/core` and not only from the Docker image.
- 5e4893f: Add a `--version` flag to the `druck` CLI. It prints the installed package version and exits; previously `druck --version` printed "unknown".

## 0.2.2

### Patch Changes

- 1f15149: Refresh the package READMEs: clearer usage and agent-workflow guidance in a consistent voice, and `@druckform/mcp` is now marked experimental.

## 0.2.1

### Patch Changes

- 5cef262: Verify the OIDC trusted-publishing release pipeline (no functional changes).

## 0.2.0

### Minor Changes

- 57a0aa8: Authoring agent surface: `list_components` now returns each component's source,
  an `acceptsElement` flag, and a contract version. New MCP tools `scaffold_component`
  and `validate_component` drive `druck new`/`druck doctor` within
  DRUCKFORM_TEMPLATES_DIR. Adds an examples gallery (`examples` template) and a
  `druckform-authoring` skill encoding the component/template contract and the
  scaffold → doctor → preview loop.
- 65fa930: Add `druck doctor --template <name>` — an authoring linter that validates a
  template's components and config: missing exports, declarative `emits` slots that
  match no param, style-token drift, unescaped param interpolation, and a `document`
  shell that forgets the body marker. JSON output via `--json`.
- 8f48474: Add a fast single-component preview loop: `druck preview-component` (with `--watch`)
  renders one component with sample params/children to a PDF, defaulting to the
  component's `meta.example`. New MCP `preview_component` tool returns a download_url.
  Internally, the render pipeline gains a non-exiting `renderToFile` core.
- a890e1c: Scaffold and auto-discover components. Drop a file in a template's `components/`
  directory and it is registered automatically (TS by filename stem, YAML by its
  `name:` field); explicit `template.yaml` entries still win. New `druck new
template` and `druck new component` generators emit ready-to-edit boilerplate
  (and a starter test for in-repo templates).
- fd75bc8: Phase 1 extensibility: templates may remove an inherited component with `null`
  (rejected for built-in `block:*`); TS components derive `requiredTokens` from a
  `tokenRef()` schema helper (no separate `meta.requiredTokens` needed); the MCP
  HTTP server binds an ephemeral port by default (`DRUCKFORM_HTTP_PORT=0`) to avoid
  clashes between concurrent instances; removed internal Satz/Letter vocabulary from
  tool and CLI descriptions.
- 0e08c7e: Phase 2 extensibility — self-contained templates:

  - Templates may declare an inline `style:` block; styles merge down the `extends`
    chain (root → leaf). The external `--style` file is now an **optional override**
    merged on top of the template's style (it was previously required).
  - The document LaTeX shell is now an overrideable `document` component (YAML or
    TS), resolved through the normal extension chain. It receives a typed
    `DocumentLayout` payload (style preamble, deduped component preamble,
    documentclass) and places the body via a marker. The engine-core packages
    (`fontspec`, `xcolor`, `graphicx`, `hyperref`, `ulem`) remain composer-injected
    and non-overridable; the `document` component owns documentclass choice,
    geometry, page style, title block, and body placement.
  - The dead `style_defaults` template field is removed in favor of inline `style:`.

- c92628b: Phase 3 extensibility — document frontmatter:

  - Documents may begin with a `---` YAML frontmatter block; body source-line
    numbers are preserved for error mapping.
  - Templates declare a `frontmatter:` schema (per-field `required`/`default`),
    merged down the `extends` chain and validated by `lint`.
  - Frontmatter values are exposed to every component via `ctx.frontmatter` (TS) and
    `{{fm.<key>}}` slots (declarative, escaped), with template-schema defaults applied.
  - The template can be selected from frontmatter (`template: <name>`); an explicit
    `--template` argument overrides it, so `--template` is now optional for
    `druck render` / `druck lint`. (The MCP `render_document` still takes `template`.)

- a8c2316: Render full GitHub Flavored Markdown: tables, ordered/nested lists, task lists,
  links, autolinks, images, blockquotes, fenced code blocks, strikethrough, and
  horizontal rules. Block-level elements are implemented as built-in components in
  the `base` template under a reserved `block:` namespace, so templates can
  override how any of them render via the existing extension chain.

### Patch Changes

- a0429d7: Render with Tectonic's network access enabled (drop `--only-cached`). Missing LaTeX packages and fonts now download on demand instead of failing when absent from the cache, so a local install no longer needs a pre-warmed cache before the first render. `--untrusted` (shell-escape hardening) is unchanged. For offline/hermetic rendering, pre-warm the cache and run Tectonic with `--only-cached` externally.
- a0429d7: Fix render output path: Tectonic names its PDF after the input stem (`document.pdf`) and ignores the requested `--out` filename, so the rendered PDF was written to the wrong path. `runTectonic` now renames the produced file to the requested output path, so `druck render --out <file>` and the MCP `finalize_job` / download step find the PDF where they expect it.
