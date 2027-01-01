---
name: druckform
description: Use when rendering Markdown documents to PDF with druckform, invoking the druck CLI, or authoring druckform-format documents with components and styles.
compatibility: Requires the `druck` CLI on PATH (from the `@druckform/core` package). Renders locally when tectonic/rsvg-convert/mmdc/java are installed, otherwise auto-relays to Docker.
---

# Druckform

Convert Markdown with composable components into styled PDFs via LaTeX, using the `druck` CLI.

## Setup and updates

Run this preflight once at the start of a druckform task, before the first render.

1. **Is `druck` available?** Run `command -v druck`.
   - If `DRUCK_BIN` is set, use that binary (a local or custom build, with no npm version to track) and skip the rest of this section.
   - If `druck` is present, go to step 2.
   - If `druck` is missing, install it, then go straight to the workflow (a fresh install is already current, so skip step 2):
     ```bash
     node -v                          # must be >= 22; have the user upgrade Node first if not
     npm install -g @druckform/core
     ```
     The CLI relays rendering to Docker automatically, so the LaTeX toolchain need not be installed. If the global install fails with `EACCES`, the user's npm needs a writable global prefix or a version manager (nvm/fnm); surface that instead of using `sudo`.
2. **Is it up to date?** (only when `druck` was already installed) Run:
   ```bash
   npm outdated -g @druckform/core
   ```
   A row (a `Latest` newer than `Current`) means an update exists: tell the user both versions and offer to run `npm install -g @druckform/core@latest`. Do not update without asking. No output means it is current. If the command errors (offline, registry unreachable), skip the check and proceed. Updating the CLI also updates the Docker image tag it renders with, so no separate step is needed.

**Where druckform renders.** In Claude Code (the terminal, the desktop app's Code tab, VS Code) the whole loop works. In claude.ai chat druckform installs, but rendering fails: the sandbox blocks the hosts Tectonic loads its LaTeX packages from. There, write the Markdown and check it with `druck lint`, and tell the user to render it in Claude Code or with the CLI on their own machine. Cowork is untested.

## CLI Commands

| Command | Required | Optional flags | Output |
|---------|----------------|-----------------|--------|
| `druck templates` | — | `--json` | list of available templates |
| `druck kit list` | — | `--json` | the kits documents here can use (name, `shortName`, description, components, templates, `approved`) |
| `druck kit add <spec>` | the kit | `-g`, `--alias` | adds a kit to the project, or with `-g` (or outside a project) to the user-wide list |
| `druck kit install` | — | `-g` | installs what `druckform.lock` (or the user-wide lock) lists, e.g. after a clone |
| `druck components -t <template>` | `--template/-t` | `--use <kits>`, `--json` | resolved components for a template (name, description, params, `acceptsChildren`, `example`, `source`, `acceptsElement`, `form`, `contractVersion`, and `ref` / `kit` where they apply) |
| `druck lint <md>` | the document | `--template/-t`, `--style`, `--json`, `--strict`, `--profile client\|internal`, `--include-drafts`, `--allow-todos` | `LintContract` — validates without rendering |
| `druck doctor -t <template>` | `--template/-t` | `--use <kits>`, `--json` | `LintContract` — validates a template's components (exports, slots, declared tokens, overrides); no document or style needed |
| `druck render <md>` | the document | `--template/-t`, `--style`, `--out` (default: next to the document, with `.pdf`), `--assets` (default: the document's folder), `--engine`, `--json`, `--profile client\|internal`, `--include-drafts` | `RenderContract` + PDF on disk |
| `druck preview-component` | `--template/-t`, `--name`, `--out` | `--use <kits>`, `--params` (JSON), `--children`, `--style`, `--watch`, `--engine`, `--json` | `RenderContract` + PDF on disk — fast one-component preview |
| `druck new component --name <n>` | `--name`; outside a project also `--template` | `--template`, `--format ts\|yaml`, `--accepts-children` | scaffolds component boilerplate |
| `druck new template --name <n>` | `--name`; a project | `--extends` | scaffolds a `template.yaml` in the project's `templates/` |

Without `--template`, `lint` and `render` take the template from the document's frontmatter, else from the project (see Projects below), else `base`. `--in <md>` still works instead of `<md>`.

**`lint` vs `doctor`:** `lint` validates a *document* against a template. `doctor` validates a *template's components* (`--template/-t`) with no document or style. Author components against `doctor`; run `lint` before rendering a document.

**Component authoring:** for authoring components or templates, invoke the `druckform-authoring` skill — it encodes the full component/template contract, the scaffold → doctor → preview loop, and the examples gallery.

## Workflow

1. **Discover** — `druck templates` (list templates) and `druck kit list --json` (installed kits with more components). If a kit fits the task, plan to add it with `use:`; if the user needs one that isn't installed, see Kits below. If there is a `druckform.yaml` in the document's folder or above it, the document belongs to a project: read that file and run these commands in its folder. Then `druck components -t <template> --json`, with `--use <kit>` for the kit's components. Read every component's `example` field to understand syntax and required params.

2. **Write the document** — a Markdown file with optional YAML frontmatter and `:::` component fences (see Document Format below). Put images next to it, or in a folder below it; image paths are relative to the document's folder.

3. **Validate (cheap, recommended)**:
   ```bash
   druck lint document.md
   ```
   Fix any findings before rendering.

4. **Render**:
   ```bash
   druck render document.md      # writes document.pdf next to it, replacing an older one
   ```
   Put the template into the frontmatter (`template: report`) or the project. Pass `--template`, `--style`, `--out` or `--assets` only to override something, and the same `--template` and `--style` to `lint`.

That's the whole loop — `render` writes the PDF directly; there is no separate upload/download step.

## Projects

A folder with a `druckform.yaml` is a project. Set one up when the user has several documents in the same look, or needs own templates or components:

```yaml
# druckform.yaml: both keys are optional
template: acme       # for documents that name none
style: brand.yaml    # relative to this file
```

- `templates/<name>/` holds the project's templates, `components/` its components. Those work in every document of the project without `use:`. To write them, use the `druckform-authoring` skill.
- `lint` and `render` search from the document's folder upwards and print `project: <path>` (`project` in the JSON). Commands without a document start in the current folder.
- Template, weakest to strongest: `base`, project, frontmatter, `--template`. Style: kits, template, project, `--style`.
- **Code in a project runs.** TypeScript and JavaScript components run when a document in the project is rendered, and also with `lint`, `components`, `doctor` and `preview-component`. If the folder comes from someone else, such as a download or an archive, read its `.ts`, `.js` and `.mjs` files before the first of these commands, and ask the user if something looks wrong.

Details are in https://github.com/druckform/druckform/blob/main/docs/design/projects.md.

## Heading ids, links and section references

- Headings get ids: trailing `{#id}` (removed from the text) or a GitHub-style slug (lower-case, only letters/digits/space/`-`/`_`, spaces to `-`, duplicates `-1`, `-2`). Ids are per file.
- `[t](chapter.md)`, `[t](chapter.md#id)`, `[t](#id)` become internal links (paths relative to the linking file; the anchor may also be the heading text, e.g. `chapter.md#Open%20Points`). URLs and other relative links stay external. Obsidian `[[file#heading]]` wiki-links are not supported.
- Frontmatter `xref-page: "true"` appends ` (p. N)` after internal links.
- `:ref[target]{kind=section}` prints the section number, `show=title` the title; target is `id`, `file.md#id` or `file.md`.
- Unresolved links and references render as plain text and warn (`unknown anchor`, `link to file not included`, `link target ... is hidden in profile`, ...); `druck lint --strict` fails on them.

## Tables, language and numbering

- Table attribute line: a paragraph with only `{ ... }` right after a table (blank line between) sets `caption="..."`, `#id`, `widths="1,3,1"` (relative column weights), `.compact` and `.numeric` (right-align numeric columns). The line prints nothing. Reference a captioned table with `:ref[id]{kind=tab}`.
- Frontmatter `lang: de` (also `en`, `fr`, `es`, `it`, `nl`) sets LaTeX's generated labels via babel (shorthands off, so `"` and `<<` print as typed); `figure-numbering: section` numbers figures and tables per section ("2.1"); `table-numeric-align: "true"` right-aligns numeric columns in every table.
- Base tables break across pages (header row repeats, caption once above the first page); inside a box such as a pull quote or figure they do not. Avoid footnotes in header cells (they repeat on every page).
- `:::landscape` ... `:::` puts wide content on landscape pages (each block starts and ends on a new page; images, diagrams and tables fit automatically). Top level only: nesting it in another component is a lint and render error.
- `::list-of-figures` and `::list-of-tables` insert the lists (captioned items only).
- Frontmatter `numberformat: comma|point` sets the decimal separator of chart data and chart numbers; default from `lang` (`comma` for de/fr/es/it/nl, else `point`).
- Lint errors: unknown `lang`, bad `figure-numbering`, `widths` count mismatch or non-positive; warnings: `#id` without caption, unknown table key, unresolved `kind=tab` reference. Details in https://github.com/druckform/druckform/blob/main/docs/write/tables.md and https://github.com/druckform/druckform/blob/main/docs/reference/errors.md#tables.

## Visibility profiles

Documents render in the `client` profile by default: `:::internal`, `audience=internal` content, `:todo[...]{who=...}` and drafts (`:::draft{note="..."}`, the `draft` attribute) are removed. `--profile internal` (or frontmatter `profile: internal`) shows internal content and todos; `--include-drafts` (or frontmatter `drafts: "true"`) shows drafts. Frontmatter `watermark: "DRAFT"` stamps internal renders. `druck lint` in the client profile fails on open todos (`--allow-todos` skips this), so use `profile: internal` while writing and `druck lint --profile client` before delivery. Render and lint print `Profile: <name> (<source>) · drafts: ...` on stderr; check it to confirm which version you produced. Full syntax is in https://github.com/druckform/druckform/blob/main/docs/write/profiles.md.

## Execution engines

`druck render` and `druck preview-component` pick where the render actually happens:

- `--engine local` — run with the tools on this machine (`tectonic`, `rsvg-convert`, `mmdc`, `java`).
- `--engine docker` — relay the same command into a Docker container (default image `ghcr.io/druckform/druckform:<cli-version>`; override with `DRUCK_DOCKER_IMAGE`, or set `DRUCK_DOCKER_PLATFORM` such as `linux/amd64` to force the container platform).
- `--engine auto` (default) — probe for the four local tools; if all are present, run locally, otherwise relay to Docker automatically. The `DRUCK_ENGINE` environment variable sets the same choice (`local`/`docker`/`auto`) when `--engine` isn't passed.

In `auto` mode a boot report (which tools were found/missing and which engine was chosen) is printed to **stderr**, so `--json` output on stdout stays clean. When relaying to Docker, paths are mounted identically (same path inside the container as outside), so the document, `--out`, `--assets`, `--style` and the paths in `druckform.yaml` need no rewriting. This applies only to `render` and `preview-component` — all other commands (`templates`, `components`, `kit list`, `lint`, `doctor`, `new`) always run locally.

## Document Format

A document may begin with an optional `---` YAML frontmatter block, followed by standard Markdown plus component directives using `:::` fences:

```markdown
---
title: Q3 Review
author: A. Hacker
---

# Document Title

Normal Markdown: **bold**, *italic*, lists, tables, code blocks.

:::component-name{param="value" other-param="value"}
Children content (Markdown, may contain nested components)
:::
```

Frontmatter values are available to components (e.g. a title block). A template may declare which frontmatter fields it accepts (and which are required) — `druck lint` reports missing required fields.

`base` (and every template extending it) accepts these optional frontmatter fields, all strings (`toc: true` in YAML arrives as the string `"true"`):

| Field | Effect |
|-------|--------|
| `title` | Renders a centered title block. Omit it and no title block is emitted at all. |
| `subtitle`, `author`, `date` | Extra lines under the title (each only shown if `title` is set). |
| `cover` | `"true"` puts the title block on its own page, vertically centered. |
| `toc` | `"true"` inserts a table of contents right after the title block. |

Components can be nested:

```markdown
:::infobox{title="Outer"}
Text here.
:::infobox{title="Inner"}
Nested content.
:::
:::
```

A container fence may have more than three colons; its closing line needs at least as many (`::::landscape` … `:::figure{…}` … `:::` … `::::`). An unclosed container is a render warning and a lint error.

## Multi-file documents

A document can be split across several Markdown files. The root file (the one you render) carries the frontmatter and pulls the others in with `::include`:

```markdown
---
title: Handbook
---

::include[01-intro.md]

::include[chapters/body.md]{shift=1}
```

The same include can be written as an Obsidian embed, on a line of its own between blank lines:

```markdown
![[01-intro]]

![](chapters/body.md)
```

`![[name]]` adds `.md` when the name has no extension. An embed is an include only when it is the only thing on its line.

Rules:
- Paths are relative to the file that contains the include, not to the root.
- `shift=N` adds N to every heading level of the included file (clamped to 1..6) and stacks through nested includes. Only `#` headings shift; setext headings (underlined) cannot, and produce a warning.
- Only the root file's frontmatter is used. Frontmatter in an included file is ignored, with a warning.
- Including the same file twice works but produces a warning.
- Include cycles and nesting deeper than 10 levels are errors, as is a missing file.
- `include` is a reserved directive name; it cannot be a component name.
- HTML comments (`<!-- ... -->`) are removed before rendering, in every file. They are kept inside fenced code, inline code and `:::raw` bodies.

These stay plain text and are not includes: `![[name|alias]]`, `![[name#heading]]`, an embed sharing a line with other text, and an embed inside a fenced code block.

Findings carry the file they came from, relative to the root file's directory, and print as `component file:line`, for example `document chapters/body.md:12`. In `--json` output the finding has a `file` field, and parse-time warnings appear in the render contract's `warnings` array.

`druck lint` exits non-zero only for findings with severity `error`. Pass `--strict` to make warnings fail as well.

## Admonitions

`base` ships a `callout` component with friendly aliases for the common variants — all container form, all take a required `title` and an optional `accent` (a style token name overriding the variant's colour):

```markdown
:::note{title="FYI"}
Body
:::

:::tip{title="Pro tip"}
Body
:::

:::warning{title="Heads up"}
Body
:::

:::danger{title="Stop"}
Body
:::
```

`callout` itself also takes a `variant` param (`info`|`tip`|`warn`|`danger`) if invoked directly instead of through an alias. `infobox` is a back-compat alias (`variant="info"`) kept for older documents.

`base` also ships `figure` (captioned container, `caption` + optional `id`), `ref` (inline cross-reference, `:ref[id]`), `pagebreak` (leaf, no params), `pullquote` (container, optional `attribution`/`accent`), `deflist` and `metadata` (leaf key/value blocks, `pairs="Key=Value; …"`), `badge` (inline, `:badge[TEXT]`) and `footnote` (inline, `word:footnote[note text]`). `base` also ships `::changelog` (leaf, no params needed): a version table from the frontmatter `changelog:` list (entries with `version`, `change`, optional `date`, `author`). Quote change texts that contain `#` or `: `. The PDF Title, Author, Subject, Keywords and language are set from the frontmatter `title`, `author`, `subtitle`, `keywords`, `lang`. Frontmatter values are kept exactly as written (`version: 1.0` stays `"1.0"`). A glossary: list YAML files (headword to definition) under the frontmatter `glossary:` (string or list), mark uses with `:term[API]` (`:term[interfaces]{key=API}` when the text differs) and place `::glossary` (or `::glossary{pages=true}`) where the list goes; it emits no heading, so write your own. Terms link only when a `::glossary` exists. `:term` is plain in headings, table headers, table captions and link text, and is not parsed in component attributes such as a figure `caption`. `druck lint` warns about undefined terms. `glossary` is a reserved frontmatter key. Run `druck components -t base --json` for the authoritative param list and each one's `example` field.

Run `druck components -t <template>` to get each component's exact parameter names, types, required status, and a working example.

## Kits

A kit adds components (and sometimes templates) to any template. druckform ships no kit: kits come from npm, a git repository, a `.tgz` file or a folder, and are installed with `druck kit add`. Name the kit in the frontmatter of the main document:

```markdown
---
template: report
use: [consulting]
---
```

- `druck kit list --json` shows the kits a document here can use: in a project the kits its `druckform.yaml` lists, elsewhere the user-wide list (`~/.druckform/kits.yaml`).
- To add a kit: `druck kit add <spec>` in a project (writes `kits:` in `druckform.yaml` and `druckform.lock`), `druck kit add -g <spec>` for all of the user's documents. `<spec>` is an npm name (`@acme/legal-kit`), `git+<url>#<tag>`, `file:<path>.tgz` or a folder. Add only kits the user named or agreed to.
- A kit from the user-wide list is used in a project with `druck kit add user:<name>` (writes `"<name>": user` under `kits:`), without repeating its source.
- After a clone or pull, `druck kit install` installs what `druckform.lock` lists. A render never downloads a kit; a missing one is an error that names `druck kit install`.
- The template decides the look, the kit the extra components. Choose them separately, and don't switch templates to get a component.
- If lint says `Unknown component 'x'. It is part of …`, add the kit it names to `use:`.
- With a prefix (`use: [{ kit: consulting, prefix: audit }]`) every component and `:ref` kind of the kit has it: `:::audit-finding`, `:ref[F-01]{kind=audit-finding}`. It is needed only when two kits share a name.
- Commands without a document take `--use consulting` (several: separated by commas; no prefixes).
- A kit with code components renders locally only on Node 26 or later. On older Node the render fails with `… Upgrade to Node 26, or render with --engine docker.` Render with `--engine docker` (needs a running Docker daemon), or ask the user to upgrade Node.

**Approvals are the user's.** Code components of a kit or a project run with the permissions their owner declares, once the user approved them. When `kit add`, `kit install`, `render` or `preview-component` says to run `druck approve`, tell the user to run `druck approve` themselves, in a terminal, in the project folder. Never run it for them, never answer its prompt, and never work around it. `lint`, `components` and `doctor` need no approval.

### Consulting kit (findings)

For client-facing reports and assessments, the kit `@druckform/consulting-kit` (short name `consulting`) adds `finding` with `impact`, `evidence` and `recommendation` nested inside it, `findings-summary`, `exec-summary` and `appendix`. It is a kit like any other: `druck kit add @druckform/consulting-kit` (with `-g` for all documents), then `use: [consulting]`. `finding` is code, so it renders locally only on Node 26+, otherwise with `--engine docker`. Run `druck components -t <template> --use consulting --json` for the params and each component's `example`; the kit's README (github.com/druckform/consulting-kit) has the full description.

## Diagrams

Include Mermaid or PlantUML diagrams as fenced code blocks — they are pre-rendered to PDF automatically:

````markdown
```mermaid
graph TD
  A[Start] --> B[End]
```
````

````markdown
```plantuml
@startuml
Alice -> Bob: Hello
@enduml
```
````

Place any `.puml` skin files next to `style.yaml` and reference them there via `diagrams.plantuml.skinRef`.

## Code

Fenced code is coloured by its language (names and aliases: `python`/`py`, `bash`/`sh`, `yaml`/`yml`, `ts`, `json`, `dockerfile`, `diff`, …). An optional `{…}` group after the language marks lines: `highlight="3,5-7"` (light band, bold number; numbers on), `numbers`/`numbers=false`, `start=N` (first line number). A file: `::code{src="deploy/nginx.conf" lang=nginx lines="10-40" highlight="12"}` (`src` relative to the file; numbers and `highlight` are the file's own line numbers; language from the extension, else add `lang=`). Inline: `` `kubectl get pods`{.sh} `` (no space before the group).

````markdown
```python {highlight="2"}
import os
password = os.environ["PW"]
```
````

No language, `text` or `plain` print plain; an unknown language prints plain with a lint warning. A marked line outside the code, a bad range, an unreadable file or an unknown attribute in the group is a lint and render error with file and line. Colours: style tokens `codeKeyword`, `codeString`, `codeComment`, `codeNumber`, `codeFunction`, `codeType`, `codeMeta`, `codeVariable`, `codeAdded`/`codeRemoved` (diff), `codeHighlight` (band), all optional. Details in https://github.com/druckform/druckform/blob/main/docs/write/code.md.

## Charts

`:::chart{type=...}` draws a chart with LaTeX (pgfplots) from a Markdown table, a ```` ```csv ```` block (`,` or `;` delimited), or `src="file.csv"` (relative to the file). Types: `bar` (`stacked`, `horizontal`, `values`), `line`, `pie` (`donut`), `scatter` (`label=<col>`), `radar` (`max`), `waterfall` (last rows `total`/`Summe`), `risk-matrix` (ID, name, likelihood, impact columns; `levels`, `x-axis=likelihood`, `*-labels`, `*-title`). Common: `caption`/`id` (numbered figure, `:ref`-able), `x`, `y`, `title`, `xlabel`, `ylabel`, `unit`, `ymin`, `ymax`, `legend=auto|none|right|below`, `height`, `width`, `show-data`, `colors`.

````markdown
:::chart{type=bar caption="Findings by severity" id=sev}
| Area     | High | Low |
|----------|------|-----|
| Network  | 3    | 2   |
| Identity | 1    | 6   |
:::
````

Numbers use the document's decimal separator and no thousands separator (`1000`, never `1,000`): the other separator is a lint and render error with file, line and column. For data written with the other separator, `numberformat=point|comma` on the chart changes how that chart's data is read (printing keeps the document's format). `id` needs a `caption`. Generated words (risk-matrix titles, key) follow `lang`. Colours: `colors="danger,accent"` on the chart names colours of the style for its series; the style tokens `chartUp/Down/Total` (waterfall) and `riskLow/Mid/High` (risk matrix) are optional. Details in https://github.com/druckform/druckform/blob/main/docs/write/charts.md.

## Directory Layout

```
document.md       # the source document; document.pdf is written here
style.yaml        # optional — overrides the template's own style, with --style
images/           # optional — used as ![](images/logo.png)
└── logo.png
```

For several documents, or with own templates and components, use a project:

```
druckform.yaml
brand.yaml                              # named by `style:` in druckform.yaml
templates/acme/template.yaml
components/signature.component.yaml
2026/offer.md
```

## Style File (style.yaml)

```yaml
$schema: "style-v1"
tokens:
  colors:
    accent:    "#2E5AAC"   # hex only, #RRGGBB
    warning:   "#B26A00"
    infoboxBg: "#EEF3FB"
  fonts:
    main: "TeX Gyre Pagella"
    mono: "JetBrains Mono"
  spacing:
    blockGap: "0.8em"
  page:
    size: a4      # a4 | letter — default a4
    margin: "2.5cm"
diagrams:
  mermaid:  { theme: "neutral" }
  plantuml: { skinRef: "skin.puml" }  # path relative to this file
```

All color values must be `#RRGGBB` (6 hex digits). The `tokens` block is required. `diagrams` is optional. `page` is optional; `size` defaults to `a4` — bundled templates render US Letter only if you explicitly set `size: letter`. `margin` sets all four sides; per-side `top`/`bottom`/`left`/`right` override it individually. Page setup compiles to `\geometry{…}`; a custom `document` shell override must call `\geometry{...}` too, never `\usepackage[...]{geometry}` (LaTeX's "Option clash" — `druck doctor` reports it).

## Error Handling

`druck render`/`druck lint` exit non-zero and report findings on failure (or with `--json`, emit a `LintContract`/`RenderContract` with `ok: false` / `status: "error"`).

Each finding has `{ severity, component, message, file?, line? }`. `line` is the source line; `file` is set for multi-file documents and is relative to the root document's directory. Text output shows `component file:line` when `file` is set, else `component:line`. `druck lint` fails only on `error` findings; add `--strict` to fail on warnings too. Render contracts list parse-time warnings under `warnings`.

Common errors:
- Missing required param → `druck lint` catches this before LaTeX runs
- Unknown component name → `druck lint` reports it as an error finding, and names the kit to add to `use:` if one has it
- Unknown reference type in `:ref{kind=…}` → error that lists the valid kinds
- LaTeX compile failure → `druck render` returns findings attributed to source lines. If they are not enough, read the full log in `<name>.druck.log` next to where the PDF would be (`log` in the JSON)

Always run `druck lint` before `druck render` to catch authoring errors cheaply.
