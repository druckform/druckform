# Druckform: Developer & Extension Guide

> Convert Markdown (+ composable components) into styled PDFs via LaTeX.
> This guide covers the full developer surface: the MCP workflow, the CLI, and how to author **styles**, **components**, and **templates**, including how to override built-in behavior.

---

## 0. Mental model

```
document.md ──► parse ──► AST ──► compose ──► document.tex ──► tectonic ──► out.pdf
   (+ ::: fences)                    ▲   ▲
                                     │   └── style.yaml  → LaTeX preamble (colors/fonts/spacing)
                                     └────── template    → components that render AST nodes
```

Two distribution surfaces, same core engine:

| Surface | Binary | Use it when |
|---------|--------|-------------|
| **CLI** | `druck` | Local rendering, scripting, CI, authoring/debugging templates |
| **MCP server** | `druckform-mcp` (via `druck mcp`) | Claude Code / agents render through a job + upload/download HTTP flow |

The render pipeline (CLI `render` and MCP `finalize_job` both call the same `renderDocument`):
1. Resolve template (walk the `extends` chain, merge components).
2. Load `style.yaml`, **check token coverage** (fails fast, before LaTeX).
3. Parse `document.md` into an AST.
4. Pre-render diagram fences (mermaid/plantuml → PDF images).
5. Compose `.tex`: preamble (packages + style + component preambles) + body.
6. Run `tectonic` (no shell-escape, `minted` is forbidden).
7. On LaTeX failure, map errors back to source lines via a source map.

---

## 1. Quick start (CLI)

```bash
# List templates and a template's components
druck templates
druck components --template base

# Validate before rendering (cheap; catches unknown components, missing params, missing tokens)
druck lint --template report --in document.md --style style.yaml

# Render to PDF
druck render \
  --template report \
  --style   style.yaml \
  --in      document.md \
  --assets  ./assets \
  --out     out.pdf
```

### CLI reference

| Command | Required flags | Optional flags | Output |
|---------|---------------|----------------|--------|
| `druck templates` | none | `--json` | template list |
| `druck components` | `--template/-t` | `--json` | resolved components for a template |
| `druck lint` | `--in` | `--template/-t` (else from frontmatter), `--style`, `--json` | `LintContract` |
| `druck doctor` | `--template/-t` | `--json` | `LintContract` |
| `druck render` | `--in`, `--out` | `--template/-t` (else from frontmatter), `--style` (overrides template style), `--assets` (default `.`), `--engine local\|docker\|auto` (default `auto`), `--json` | `RenderContract` + PDF on disk |
| `druck preview-component` | `--template/-t`, `--name`, `--out` | `--params` (JSON), `--children`, `--style`, `--engine local\|docker\|auto` (default `auto`), `--watch`, `--json` | `RenderContract` + PDF on disk |
| `druck new component` | `--name`, `--template` | `--format ts\|yaml` (default `ts`), `--accepts-children` | emits component boilerplate under the template's `components/` dir |
| `druck new template` | `--name` | `--extends` | emits `template.yaml` boilerplate in `$DRUCKFORM_TEMPLATES_DIR/<name>/` |
| `druck mcp` | none | none | starts the MCP server (spawns `druckform-mcp`) |

`--json` makes every command emit a stable machine-readable contract (see [§9](#9-contracts--types)). `render`/`lint`/`preview-component` exit non-zero on findings.

#### Preview a component

`druck preview-component` renders a single component; no full document required. It synthesizes the directive in the component's own `form` (inline `:name[…]{…}`, leaf `::name[…]{…}`, or container `:::name{…} … :::`, from `meta.form`), so the preview exercises the same render path a real document would. It does not target `block:*` built-ins or the `document` shell (renderer-internal). It is the fastest authoring feedback loop for component authors.

It cannot preview the `document` shell or `block:*` overrides in isolation, both
are renderer-internal and are never invoked as a `:::` block (see [§6.5](#65-overriding-the-document-shell-page-layout)
and [§7](#7-built-in-block-elements-gfm)). Iterate on those with a full `druck render`
against a small test document instead.

```bash
druck preview-component \
  -t base \
  --name infobox \
  --params '{"title":"Note"}' \
  --children 'Body text here.' \
  --out /tmp/p.pdf
```

When `--params` and `--children` are omitted, the component's `meta.example` is used as the default input, so a bare invocation gives you a working preview immediately:

```bash
druck preview-component -t base --name infobox --out /tmp/p.pdf
```

Use `--watch` to re-render on every change to the component source file (useful while editing a component implementation):

```bash
druck preview-component -t base --name infobox --out /tmp/p.pdf --watch
# Stays running; re-renders each time the component file is saved.
```

Note: `--params` values are interpolated into `key="value"` fence attributes, so values containing double-quotes are not supported (matches the parser's attribute regex).

> **Token check happens before LaTeX.** If a component declares `requiredTokens` your style doesn't provide, `render` exits with an error finding and never invokes tectonic. See [§4.4](#44-token-coverage-the-one-gotcha).

### 1.1 Execution engines

`druck render` and `druck preview-component` choose where the render actually runs:

- `--engine local`: spawn `tectonic`/`rsvg-convert`/`mmdc`/`java` directly on this machine.
- `--engine docker`: relay the same invocation into a Docker container.
- `--engine auto` (default): probe for the four local tools; if **all** are found, run locally; if **any** are missing, relay to Docker automatically.

The `DRUCK_ENGINE` environment variable (`local`/`docker`/`auto`) sets the same choice and is used whenever `--engine` is not passed; `--engine` wins if both are set.

The Docker image defaults to `ghcr.io/druckform/druckform:<cli-version>` (the installed `@druckform/core` package's own version) and can be overridden with `DRUCK_DOCKER_IMAGE`. The image is published multi-arch (linux/amd64 + linux/arm64), so it runs natively on Apple Silicon; set `DRUCK_DOCKER_PLATFORM` (e.g. `linux/amd64`) to force a specific platform when relaying.

In `auto` mode, a boot report (which of `tectonic`/`rsvg-convert`/`mmdc`/`java` were found, their resolved paths, and which engine was picked) is printed to **stderr**. This keeps `--json` output on stdout machine-readable even when the auto-probe runs.

**Identity mounts:** when relaying to Docker, druckform bind-mounts the current working directory, the parent directories of the file inputs `--in`/`--out`/`--style`, and the `--assets` directory (and `DRUCKFORM_TEMPLATES_DIR`, if set) itself at the **same absolute path** inside the container as outside, and runs with the current directory as `-w` (working directory). Relative paths you pass on the command line therefore resolve the same way whether the render happens locally or in the container; no path rewriting needed.

This engine selection applies **only** to `render` and `preview-component`. All other commands (`templates`, `components`, `lint`, `doctor`, `new`, `mcp`) always run locally.

---

## 2. The MCP workflow

> The CLI (`druck`) is the primary interface for rendering and authoring; the MCP server below is an optional alternative for host integrations (e.g. Claude Code) that prefer a job/upload/download flow over shelling out to a binary.

The MCP server exposes tools for rendering and for component authoring. Rendering is a job: create → upload a ZIP → (validate) → finalize → download.

| Tool | Input | Returns |
|------|-------|---------|
| `list_templates` | none | `{ schemaVersion, templates: [{ name, extends, origin, description? }] }` |
| `list_components` | `template: string` | `{ schemaVersion, template, components: [{ name, description, params, acceptsChildren, example?, source, acceptsElement, form, contractVersion }] }` ¹ |
| `render_document` | `template: string, style: string` | `{ job_id, upload_url, download_url, expires_at, manifest_spec }` |
| `render_markdown` | `document: string, template?, style?` | `{ job_id, download_url, expires_at }` **or** `{ status: "error", error }` |
| `preview_component` | `template: string, name: string, params?, children?` | `{ job_id, download_url, expires_at }` **or** `{ status: "error", error }`: previews any inline/leaf/container component (synthesized in its own `form`); the `document` shell and `block:*` overrides cannot be previewed this way |
| `validate_document` | `job_id: string` | `{ schemaVersion, ok, findings }` |
| `finalize_job` | `job_id: string` | `{ status: "ok", download_url }` **or** `{ status: "error", error: { summary, findings } }` |
| `list_job_files` | `job_id: string` | `{ job_id, files: [{ name, size, checksum }] }` |
| `refresh_job` | `job_id: string` | `{ job_id, upload_url, download_url, expires_at }` |
| `delete_job` | `job_id: string` | `{ status: "deleted", job_id }` |
| `validate_component` | `template: string` | `LintContract`: runs `druck doctor` on a user template; requires `DRUCKFORM_TEMPLATES_DIR` |
| `scaffold_component` | `template: string, name: string, kind?: "ts"\|"yaml", acceptsChildren?: boolean` | `{ created: string[] }`: runs `druck new component`; requires `DRUCKFORM_TEMPLATES_DIR` |

> ¹ **Enriched `list_components` fields:** each component entry now includes `source` (the resolved file path, `"built-in"` for `block:*` components), `acceptsElement` (true for `block:*` components that receive a typed `BlockElement` payload), `form` (the directive form: `"inline"`, `"leaf"`, or `"container"`; defaults to `"container"`), and `contractVersion` (the component contract semver, currently `"1"`). These fields are useful for authoring agents that need to distinguish user-defined components from built-ins and know how each is invoked.

**Authoring tooling for agents:** for interactive component authoring inside an agent session, use the [`druckform-authoring` skill](../claude-plugin/skills/druckform-authoring/SKILL.md) instead of calling these tools directly. It encodes the full contract, drives the scaffold → doctor → preview loop, and points to the [examples gallery](examples-gallery.md) for working reference components.

`style` (for `render_document`) is the **path of the style file inside the ZIP** (e.g. `"style.yaml"`, or `"styles/corporate.yaml"` if nested).

**No-ZIP shortcut:** for an asset-less document, skip the ZIP/upload dance entirely: call `render_markdown({ document })` with the Markdown text inline (`template`/`style` optional; the template may come from the document's frontmatter, the style from the template). It returns a `download_url` directly. Use the `render_document` + upload + `finalize_job` flow only when the bundle has assets (images, `.puml` skins).

### 2.1 End-to-end

```bash
# 1) Discover (read each component's `example` to learn its syntax)
#    MCP: list_templates → list_components({ template: "report" })

# 2) Create the job
#    MCP: render_document({ template: "report", style: "style.yaml" })
#    → { job_id, upload_url, download_url, expires_at, manifest_spec }

# 3) Build and upload the ZIP bundle
mkdir -p /tmp/bundle/assets
cp document.md style.yaml /tmp/bundle/
cp -r assets/* /tmp/bundle/assets/ 2>/dev/null || true
( cd /tmp/bundle && zip -r /tmp/bundle.zip . )

curl -X PUT -H "Content-Type: application/octet-stream" \
  --data-binary @/tmp/bundle.zip \
  "<upload_url>"

# 4) Validate (recommended, cheap)
#    MCP: validate_document({ job_id })  → { ok, findings }
#    If ok=false: fix the document and start a NEW render_document job.

# 5) Finalize (runs the render pipeline)
#    MCP: finalize_job({ job_id })  → { status: "ok", download_url }

# 6) Download
curl -o out.pdf "<download_url>"
```

### 2.2 ZIP bundle layout

```
bundle.zip
├── document.md        # required, at zip root
├── style.yaml         # required; its path is the `style` arg to render_document
└── assets/            # optional — images, .puml skins, etc.
    ├── logo.png
    └── skin.puml
```

### 2.3 Limits & lifecycle (defaults)

| Thing | Default | Source of truth |
|-------|---------|-----------------|
| `upload_url` / `download_url` TTL | **15 min**, single-use | url tokens |
| Job TTL | **1 hour** (reaped every 5 min) | job store |
| Max upload size | **55 MB** | http server |
| Max uncompressed bundle | **50 MB**, **≤ 1000 entries** | hardened unzip (zip-slip protected) |
| Jobs dir | `/work/jobs` | `DRUCKFORM_JOBS_DIR` |
| Max concurrent jobs | `10` | `DRUCKFORM_MAX_JOBS` |

Job states: `pending → uploaded → rendering → done` (or `error`). `validate_document` and `finalize_job` both require the job to be in `uploaded` state (i.e. after a successful upload).

### 2.4 Error handling

`finalize_job` returns `{ status: "error", error: { summary, findings } }`. Each finding is `{ severity, component, message, line? }` where `line` points at `document.md`. Common cases:

- **Missing required param / unknown component** → caught by `validate_document` *before* LaTeX runs.
- **Missing style token** → caught by the pre-LaTeX token check.
- **LaTeX compile failure** → `finalize_job` findings, attributed to source lines via the source map.

Always `validate_document` before `finalize_job` to catch authoring errors cheaply.

### 2.5 Edit loop (delta uploads)

A job's files persist (kept alive on each upload/finalize, capped at 24h), so you can re-render after a tweak **without re-uploading unchanged assets**:

```bash
# After the first render_document → upload → finalize → download cycle:
# 1) See what's on the job and its checksums
#    MCP: list_job_files({ job_id })  → [{ name, size, checksum }]
# 2) Diff locally; build a zip of ONLY the changed files (e.g. just document.md)
# 3) Get fresh URLs (re-issues tokens + extends TTL)
#    MCP: refresh_job({ job_id })  → { upload_url, download_url, expires_at }
# 4) PUT the partial zip to the new upload_url (it MERGES over the job dir —
#    unchanged assets already on disk are reused)
curl -X PUT --data-binary @delta.zip "<upload_url>"
# 5) MCP: finalize_job({ job_id }) → re-render → download
# When done: MCP: delete_job({ job_id })
```

`refresh_job` issues new single-use tokens each time; `delete_job` frees the job's working directory.

---

## 3. Document format

Standard Markdown, plus component directives via `:::` fences.

### 3.1 Components in the document

```markdown
# Title

Normal Markdown: **bold**, *italic*, `code`, lists, tables, links.

:::infobox{title="Note" accent="accent"}
Body text — **may contain** nested Markdown and components.
:::
```

Components nest:

```markdown
:::infobox{title="Outer"}
Outer body.
:::infobox{title="Inner"}
Nested.
:::
:::
```

Attribute values live in the `{...}` block on the fence line. Run `druck components -t <template>` (or `list_components`) to see each component's exact params, whether it `acceptsChildren`, and a working `example`.

### 3.2 Directive components (inline / leaf / container)

Components are invoked with **generic directives**: one syntax, three forms, distinguished by colon count:

| Form | Syntax | `meta.form` | Emits |
|------|--------|-------------|-------|
| inline | `:name[content]{attrs}` | `"inline"` | inline LaTeX, spliced mid-paragraph |
| leaf | `::name[content]{attrs}` | `"leaf"` | block LaTeX, single line, no nested body |
| container | `:::name{attrs}` … `:::` | `"container"` (default) | block LaTeX, can nest further Markdown/components |

`ComponentMeta.form?: "inline" | "leaf" | "container"` (`src/sdk/types.ts`) declares the form; omitting it defaults to `"container"`. Parser grammar (`src/parse/parser.ts`):

- Container open: `^:::([A-Za-z][\w-]*)\s*(?:\{([^}]*)\})?\s*$`, closed by a `:::`-only line.
- Leaf: `^::([A-Za-z][\w-]*)(?:\[([^\]]*)\])?\s*(?:\{([^}]*)\})?\s*$`, one line, no closing fence.
- Inline is handled by a markdown-it inline rule (`src/latex/inline-directive.ts`), not the block parser.
- Inside fenced code (backtick or tilde fences) none of these match: directive lines in a code block stay literal text.

#### Attribute model `{#id .class key=val}`

`src/parse/directive-attrs.ts` parses the text inside `{...}` into a flat `Record<string, string>`, space-separated tokens:

- `#id`: sets `id`; if given more than once, the **last one wins**.
- `.class`: adds a class; multiple `.class` tokens **combine** into a single space-joined `class` value.
- `key="value"` / `key='value'` / `key=value` (bare, no whitespace): a regular attribute.
- a bare `key` with no `=` becomes `key="true"`.

```markdown
:::infobox{#note .highlight accent="warning"}
Body.
:::
```

#### Inline firing rule

The inline rule (`src/latex/inline-directive.ts`) only fires at a `:` when: the name is letter-initial (`[A-Za-z][\w-]*`), and it is **immediately** followed by `[content]` and/or `{attrs}`; at least one of the two is required. This is deliberate: it's what keeps ordinary prose colons (`10:30`, `localhost:8080`) from being parsed as directives: a bare `:word` with nothing bracketed after it is left as literal text. To escape a colon that would otherwise start a directive-looking token, use `\:`; this is standard Markdown backslash-escaping (`:` is an escapable punctuation character), so markdown-it consumes the escaped colon as literal text before the directive rule sees it; no directive-specific escape logic is involved.

An inline/leaf/container name that resolves to no registered component in the active template is a hard error (`Unknown component '<name>' at line N` from the composer); there's no silent passthrough.

**Form/output contract:** inline components must return inline-safe LaTeX (no paragraph breaks); leaf and container components emit block-level LaTeX. The composer itself doesn't branch on `form`; it just calls `render` for `block.name/params/children` as before, so this is a contract on the component author, not a runtime check.

#### The `raw` escape hatch

`raw` is a reserved directive name, valid in all three forms, that passes its body through **verbatim** (unescaped) instead of going through a component's `render`:

```markdown
:::raw{format=latex}
\clearpage
:::
```

```markdown
::raw[\vspace{1em}]{format=latex}
```

```markdown
Inline raw: :raw[\textbackslash]{format=latex} inline latex.
```

Only `format=latex` is honored by druckform's LaTeX pipeline (the raw body is emitted as-is; see `composer.ts` / `tokens-to-latex.ts`, which check `params.format === "latex"`). `format=html` is reserved for a future Obsidian renderer and is **skipped** (emits nothing) by druckform. Reach for `raw` when you need LaTeX the component model genuinely can't express, rather than reaching for `escapeTeX`/`Tex` workarounds in a component.

#### Portability (Obsidian) intent

This directive syntax follows the CommonMark "generic directives" convention (the same one implemented by the micromark/remark-directive ecosystem) rather than a druckform-specific dialect. The motivation is forward compatibility: the same `document.md` source should, in principle, be renderable by a future Obsidian plugin implementing the same convention (live preview / reading mode) without any druckform-specific preprocessing. That plugin does not exist as part of this project; the syntax choice simply keeps the door open.

### 3.3 GFM block elements

Full GitHub Flavored Markdown is rendered by built-in `block:*` components (see [§7](#7-built-in-block-elements-gfm)): headings, lists (incl. nested + task lists), tables with alignment, blockquotes, fenced code, images, links/autolinks, strikethrough, horizontal rules.

```markdown
## Heading

- [x] done
- [ ] todo

| Left | Center | Right |
|:-----|:------:|------:|
| a    | b      | c     |

> a blockquote

~~struck~~ and a [link](https://example.com).
```

### 3.4 Diagrams

Mermaid / PlantUML fenced code blocks are **pre-rendered to PDF images** before Markdown conversion (so they never hit `block:codeblock`):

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

PlantUML skins: put a `.puml` file in `assets/` and reference it from `style.yaml` via `diagrams.plantuml.skinRef`.

**Mermaid labels are plain text.** druckform sets `htmlLabels:false`, because the
SVG→PDF step (`rsvg-convert`/librsvg) cannot render the HTML that Mermaid emits in
`<foreignObject>` by default; every label would silently disappear otherwise.
Mermaid labels are rendered as SVG `<text>` instead. **Consequence:** rich HTML
inside labels (bold, links, `<br>`) is not supported; use plain-text labels.

**Brand colours** via `diagrams.mermaid.themeVariables` in `style.yaml`, either
inline:

```yaml
diagrams:
  mermaid:
    themeVariables: { primaryColor: "#FFE7D1", primaryBorderColor: "#FF6b00",
                       lineColor: "#FF6b00", primaryTextColor: "#1A1A1A" }
```

or via a JSON file referenced by `diagrams.mermaid.themeVariablesRef` (resolved
relative to the style file):

```yaml
diagrams:
  mermaid:
    themeVariablesRef: "mermaid-theme.json"
```

Whenever `themeVariables` are present (inline or via `themeVariablesRef`),
druckform forces Mermaid's `base` theme; it's the only theme that honours all
variables. `theme` alone (with no `themeVariables`) selects a named Mermaid theme
(`default`/`forest`/`dark`/`neutral`).

**Height cap:** diagrams are capped at `0.82\textheight` by default so a tall graph
never overflows the page (aspect ratio is preserved; only oversized diagrams
shrink). A document shell can retune the cap for the whole document:

```latex
\renewcommand{\druckDiagramMaxHeight}{0.7\textheight}
```

Or override a single diagram from Markdown by adding `maxheight=<n>` (a fraction
of `\textheight`) to the fence info-string:

````markdown
```mermaid maxheight=0.5
graph TD
  A[Start] --> B[End]
```
````

Images (`![alt](src)`) get the same treatment via `\druckImageMaxHeight`
(default `0.82\textheight`) and a `maxheight=<n>` directive placed in the image
title instead of the fence info-string:

```markdown
![alt](figure.pdf "maxheight=0.5")
```

```latex
\renewcommand{\druckImageMaxHeight}{0.5\textheight}
```

### 3.5 Frontmatter

A document may begin with a `---` YAML frontmatter block (it must be the very first line, with a closing `---`):

```markdown
---
template: report
title: Q3 Review
author: A. Hacker
---

# Heading
```

- **Template selection:** `template:` picks the template, so `--template` is optional. An explicit `--template`/`-t` arg **overrides** the frontmatter value.
- **Available to every component:** frontmatter values are exposed as `ctx.frontmatter.<key>` (TS components) and `{{fm.<key>}}` slots (declarative, escaped). The `document` shell is the usual consumer (title block / `\maketitle`).
- **Validated against the template's schema:** a template declares which fields it accepts (and which are required / their defaults):

```yaml
# template.yaml
frontmatter:
  title:  { required: true }
  author: { required: false }
  date:   { default: "n.d." }
```

`druck lint` reports missing required frontmatter; schema `default`s are applied before components see the values. The frontmatter schema **merges down the `extends` chain** (like style). `ctx.frontmatter` values are strings.

```ts
// a TS component reading frontmatter
export const render: Component<typeof schema> = (_p, _c, ctx) =>
  ctx.frontmatter.title ? `\\title{${escapeTeX(ctx.frontmatter.title)}}\\maketitle` : "";
```

```yaml
# a declarative component reading frontmatter
emits: |
  \section*{{{fm.title}}}
```

`ctx.frontmatter` is a flat string map: values exactly as written, and a list of plain values joined with `, `. An empty list, a list containing maps or nested lists, and maps are not in it. For those, read `ctx.frontmatterData` (type `FrontmatterValue`, exported from `@druckform/core`): `string | FrontmatterValue[] | { [key: string]: FrontmatterValue }`. It holds the whole frontmatter after the same normalisation (booleans, absent keys), and schema `default`s fill it too. It is read-only for components.

```ts
// a TS component reading structured frontmatter
const entries = ctx.frontmatterData.changelog;
if (Array.isArray(entries)) {
  for (const entry of entries) {
    // entry is a FrontmatterValue: narrow it before use
  }
}
```

The engine writes the PDF Title, Author, Subject, Keywords and language from the frontmatter with a `\hypersetup{...}` in the document head, before the style and component preambles. A template overrides any of them with its own `\hypersetup` in its style or a preamble.

#### Glossary terms: `ctx.glossary` and `ctx.plainContext`

`ctx.glossary` is a `GlossaryView` (exported with `GlossaryEntry` from `@druckform/core`). It holds only terms that are both used in the visible document and defined in the `glossary` files:

- `hasGlossary`: a visible `::glossary` exists.
- `entries`: sorted `GlossaryEntry` list (`key`, `definition`, `target` for `\hyperlink`, and `useLabel` for `\pageref`, when set).
- `lookup(key)`: the entry for a headword, or `undefined`.
- `use(key, plain)`: records one use; returns `{ first, label? }`. `first` is true for the first non-plain use, in source order; `label` is set on that use when the entry has a `useLabel`.
- `claimTargets()`: true on the first call only; the first `::glossary` owns the link targets.

`glossaryKey(content, key?)` gives the headword for a term: `key` when given, otherwise the plain text of the Markdown `content` (`ctx.directiveContent`), trimmed and whitespace-collapsed and `emptyGlossaryView()` gives an inert view. Both are exported from `@druckform/core`. `RenderCtx.glossary` is required, so a hand-built `RenderCtx` (for example in a component test) needs `glossary: emptyGlossaryView()`.

`ctx.plainContext` is `true` while the component renders in heading text, table header cells, a table caption from the attribute line, or link text. `:term` returns its children unstyled there. A component that nests other inline content can use it the same way.

Restyle terms with the macros `base` defines via `\providecommand`: `\druckTermFirst{...}` (first use, italic by default) and `\druckTerm{...}` (later uses, plain). Redefine them in a template style or preamble with `\renewcommand`. The page in `::glossary{pages=true}` is guarded with `\ifcsname`, so a missing label prints no page.

Only `render` relays to Docker, and it mounts the directories of the `glossary` files so they resolve at the same path in the container.

#### Reading frontmatter in the document shell

The document shell receives frontmatter twice: on the `DocumentLayout` payload
(`element.frontmatter`) and mirrored on `ctx.frontmatter` (same values; either is
fine to read). A typical title block:

```ts
import { escapeTeX, type BlockElement, type DocumentLayout, type RenderCtx } from "@druckform/core";

export function render(_p: unknown, _c: string, ctx: RenderCtx, el?: BlockElement | DocumentLayout) {
  if (!el || el.kind !== "document") return "DRUCKFORM_BODY";
  const fm = el.frontmatter; // === ctx.frontmatter
  const title = escapeTeX(fm.title ?? "");
  const subtitle = escapeTeX(fm.subtitle ?? "");
  return [
    el.stylePreamble,
    "\\begin{document}",
    `{\\Huge\\bfseries ${title}\\par}`,
    subtitle ? `{\\Large ${subtitle}\\par}` : "",
    "DRUCKFORM_BODY",
    "\\end{document}",
  ].join("\n");
}
```

(This example omits `componentPreamble` and the engine-core packages for brevity;
a real shell must still emit `el.componentPreamble` per [§6.5](#65-overriding-the-document-shell-page-layout).)

### 3.6 Cross-references (`figure` / `ref`)

Markdown links between files and `:ref{kind=section}` are resolved by the engine, not by a component: it assigns every heading a label and passes it to `block:heading` as `element.id` (see [§7.1](#71-the-element-payload)). With frontmatter `xref-page: "true"`, internal links are followed by ` (\druckPageRefText~\pageref{...})`; the engine defines `\druckPageRefText` as `p.` and a template preamble can `\renewcommand` it. Authoring syntax is in `docs/authoring.md`.

Inside a component, `ctx.resolveSection(target)` returns the LaTeX label of the heading that `target` (`id`, `file.md#id` or `file.md`) points to, resolved relative to the file being rendered, or `undefined`. For an inline directive, `ctx.directiveContent` holds the raw `[content]` text (the `ref` component uses both). Code that builds its own `RenderCtx` must supply `resolveSection`.

`ref` (`templates/base/components/ref.ts`) is the inline cross-reference: `:ref[arch]` emits `\ref{fig:arch}`. Which namespace it targets is `params.kind`, a zod enum (`z.enum(["fig", "finding"]).default("fig")`), not a free string — a typo'd kind would otherwise produce a dangling `\ref` that LaTeX renders as `??` with only a warning, rather than a lint-time error.

`kind` is an enum each template family extends when it introduces its own referenceable thing: `consulting`'s `finding` component adds the `"finding"` case, so `:ref[F-01]{kind=finding}` emits `\ref{finding:F-01}`. Because a finding's id is author-assigned rather than a LaTeX counter, `\ref` there prints the id itself back (`F-01`), not a page number — page numbers for findings are what `::findings-summary` lists, via the ordinary `\pageref` machinery underneath `\@starttoc`.

Both sides of a label go through `sanitizeLabelId` (`@druckform/core`) — `figure`/`finding` when they emit `\label{...}`, `ref` when it emits `\ref{...}` — so the two agree on the same sanitised identifier even if the author's id contains characters LaTeX can't use in a label.

---

## 4. Styles (`style.yaml`)

A style is **pure design tokens**. The compiler turns tokens into a LaTeX preamble; components reference tokens by name; they never hard-code colors.

### 4.1 Anatomy

```yaml
# yaml-language-server: $schema=../../schemas/style-v1.json
$schema: "style-v1"
tokens:
  colors:                       # name → #RRGGBB (6 hex digits only)
    accent:    "#2E5AAC"
    warning:   "#B26A00"
    infoboxBg: "#EEF3FB"
  fonts:
    main: "Liberation Serif"    # → \setmainfont  (needs the font installed)
    mono: "Liberation Mono"     # → \setmonofont
    # OR, with fontspec options:
    # main: { name: "Noto Sans", options: "AutoFakeBold=2.2" }
  spacing:                      # name → any CSS/TeX length
    blockGap: "0.8em"
  page:                         # optional — paper size and margins
    size: a4                    # a4 | letter — default a4
    margin: "2.5cm"             # all four sides; per-side top/bottom/left/right override it
diagrams:                       # optional
  mermaid:  { theme: "neutral" }
  plantuml: { skinRef: "skin.puml" }   # path relative to assets/
```

`tokens` is required. `diagrams` is optional. Colors must be `#RRGGBB`.

### 4.2 What each token compiles to

`compileStyle()` emits (token name is capitalized and prefixed with `druck`):

```latex
% colors  →  a color AND a convenience switch macro
\definecolor{druckAccent}{HTML}{2E5AAC}
\newcommand{\druckAccent}{\color{druckAccent}}

% fonts
\setmainfont{Liberation Serif}
\setmonofont{Liberation Mono}

% spacing  →  a length register
\newlength{\druckBlockGap}
\setlength{\druckBlockGap}{0.8em}

% page  →  applied via \geometry{…}, not a package load
\geometry{a4paper,margin=2.5cm}
```

So token `accent` → color name **and** macro `\druckAccent`; token `blockGap` → length `\druckBlockGap`; `page` → a single `\geometry{…}` call (size first, then `margin`, then any per-side `top`/`bottom`/`left`/`right`, in that order, since geometry honours the last option it sees for a given side).

**Font options for variable fonts (bold not rendering).** A font token may be a
bare string or `{ name, options }`; `options` is spliced as `\setmainfont{name}[options]`.
This matters for variable fonts (e.g. Noto Sans on macOS ships as a variable-only
font), which can leave `\bfseries` silently rendering as Regular weight, because
fontspec can't select a distinct Bold instance from a single variable font file.
Fix it by setting a fontspec option via the token:

```yaml
fonts:
  main: { name: "Noto Sans", options: "AutoFakeBold=2.2" }
```

which compiles to:

```latex
\setmainfont{Noto Sans}[AutoFakeBold=2.2]
```

⚠️ **There is no `\setsansfont`.** Only `fonts.main` (→ `\setmainfont`) and
`fonts.mono` (→ `\setmonofont`) are emitted; there is no `fonts.sans` token and no
`\sffamily` configuration. If `fonts.main` is itself a sans-serif font, body text
inherits it (LaTeX's default family is `\rmfamily`, driven by `\setmainfont`); there
is no separate mechanism to configure `\sffamily` output.

### 4.3 How components reference tokens

At render time components get a `RenderCtx`:

```ts
interface RenderCtx {
  token(name: string): string;   // "accent" → "\\druckAccent"  (the macro NAME)
  style: StyleTokens;            // raw values: { colors, fonts, spacing }
  frontmatter: Record<string, string>;   // document frontmatter, defaults applied
  templateDir: string;           // absolute root dir of the defining template
  asset(ref: string): string;    // resolve a template-bundled file to an absolute path
  profile: "client" | "internal"; // effective visibility profile of this render
  includeDrafts: boolean;        // true when draft content is rendered
}
```

`profile` and `includeDrafts` are required fields: code that builds its own `RenderCtx` must supply them. Hidden content (`audience`, `draft`, `:::internal`) is removed before components run, so a component only needs `ctx.profile` to vary its own output (for example an "Internal" running header). `composeDocument` takes an optional trailing `visibility` argument (default `client`, drafts hidden); callers must pre-filter the tree with `filterVisible`.

Reserved names: the directives `raw`, `include`, `internal` and `draft` cannot be component names, and the params `audience` and `draft` cannot be declared in a component schema (the engine removes them before the component sees its params; `druck doctor` reports an error). A registration's `defaults` may set them (for an always-internal alias); the directive's own attributes win, and an invalid `audience` there is an error in `render`, `lint` and `druck doctor`. `todo` and `todo-summary` are engine-managed by identity (`meta.name`): a template's own `todo` or an alias of it renders nothing in `client` and is a lint error there. `filterVisible(nodes, visibility, components?)` takes the resolved components so defaults and todo aliases count. A template with its own `document` shell does not get the base watermark: add the frontmatter `watermark` text yourself, only when `ctx.profile === "internal"`.

(`frontmatter`, `templateDir`, and `asset` are covered in [§3.5](#35-frontmatter)
and [§5.4](#54-template-bundled-assets-ctxasset-ctxtemplatedir).)

`ctx.style` exposes the raw token values as-is from the resolved style:
`{ colors: Record<string,string>, fonts: { main?: FontSpec, mono?: FontSpec }, spacing: Record<string,string> }`
(no `druck` prefixing, no macro wrapping). Reach for it when a shell or component
needs the raw value rather than a LaTeX macro, e.g. `ctx.style.fonts.main` to read
the configured main font name/options directly, as distinct from `ctx.token(name)`,
which always returns the `\druck<Name>` macro string.

- TS component: `ctx.token("accent")` → the string `\druckAccent` to splice into LaTeX;
  `ctx.color("accent")` → the bare colour name `druckAccent`.
- Declarative component: a `token`-typed param's `{{slot}}` is replaced by `ctx.token(...)`,
  a `color`-typed param's by `ctx.color(...)`.

#### Tokens: color name vs. switch macro

A style color token `accent` compiles to **both**:
- a color **named** `druckAccent` (use in color-key arguments, no backslash), and
- a switch **macro** `\druckAccent` (use in running text to switch color).

`ctx.token("accent")` returns the **macro** form (`\druckAccent`). `ctx.color("accent")`
returns the **name** (`druckAccent`). Use the name in color arguments:

```latex
% tcolorbox
\begin{tcolorbox}[colframe=druckAccent, colback=druckAccent!6, coltitle=druckAccent]
...
\end{tcolorbox}

% colortbl
\rowcolor{druckAccent}  \arrayrulecolor{druckAccent}

% xcolor mix
\color{druckMuted!30}
```

Splicing `ctx.token("accent")` (→ `\druckAccent`) into a `colframe=`/`\rowcolor{}`
argument breaks; those need the bare **name**, so use `ctx.color`:

```ts
export const meta = { /* … */ requiredTokens: ["calloutBg", "accent"] };
// …
Tex`\begin{tcolorbox}[colback=${raw(ctx.color("calloutBg"))}, colframe=${raw(ctx.color("accent"))}]`
```

(A `tokenRef("x")` param is a *required* string, and adding `.default()` hides the
token from the loader. For a colour the author may override per use, prefer the
declarative `color` param below.)

In a declarative component, type the param `color`:

```yaml
params:
  bg: { type: color, required: false, default: calloutBg }
emits: |
  \begin{tcolorbox}[colback={{bg}}]…\end{tcolorbox}
```

`ctx.color` throws when the name is not a colour token of the resolved style
(`Unknown colour token 'x'; defined colours: …`), so a typo fails at render time with
a clear message instead of as a LaTeX "undefined color" error. `druck doctor` counts
`ctx.color("x")` as a use of token `x`, like `ctx.token`.

### 4.4 Token coverage (the one gotcha)

A component can declare which tokens it needs (`requiredTokens`). Before LaTeX runs, druckform checks the style provides them, else it errors.

The set of "available" token names is built from your style as:

```
colors.*            → token names as-is        (e.g. "accent", "warning")
spacing.*           → token names as-is        (e.g. "blockGap")
fonts.main present  → "fontMain"   ⚠ NOT "main"
fonts.mono present  → "fontMono"   ⚠ NOT "mono"
```

⚠️ **Fonts are special:** to satisfy a `requiredTokens: ["fontMain"]`, your style must set `tokens.fonts.main`. There is no token literally named `main`.

**Declaring extra required tokens on a declarative component.** A `*.component.yaml`
file may declare a top-level `requiredTokens: [tokenA, tokenB]` list (separate from
`params`):

```yaml
name: warningBox
params:
  title: { type: string, required: true }
requiredTokens: [warning]
preamble: |
  \newenvironment{warningBox}{...}{...}
emits: |
  \begin{warningBox}
  {{children}}
  \end{warningBox}
```

This is required whenever a token is used only in hardcoded `emits`/`preamble` LaTeX
(e.g. a literal `colframe=druckWarning` baked into `preamble`) rather than through a
`token`-typed param. **Doctor's token-coverage check does not scan `emits`/`preamble`
text for `druck<Name>` references**: only param-derived tokens (`token`-typed params,
`tokenRef()` in TS schemas) and declared `requiredTokens` are tracked. A token used
only in raw LaTeX and never declared this way will silently skip coverage checking;
render succeeds even if the style is missing that color, and you only find out from a
LaTeX-level "undefined color" failure.

### 4.5 Where style comes from (template style + optional override)

A template **carries its own style**. Declare it inline in `template.yaml`:

```yaml
# template.yaml
name: report
extends: base
style:
  tokens:
    colors:
      accent: "#B26A00"
```

Resolution, lowest → highest precedence:

```
base.style  →  …each template in the extends chain…  →  leaf.style  →  external --style (if any)
```

- Styles **merge down the `extends` chain** (per-token; child wins), exactly like component defaults.
- The external `--style` file is now **optional**; when given, it merges on top of the template's style. Omit it and you get the template's own style.
- Token coverage (§4.4) runs against the **fully merged** effective style.

```bash
druck render -t report --in doc.md --out out.pdf            # template's style
druck render -t report --in doc.md --style brand.yaml --out out.pdf   # brand.yaml overrides
```

---

## 5. Creating a component

Two kinds. **Use declarative YAML** for simple "wrap children in an environment" components; **use TypeScript** when you need logic, enums, computed values, or asset handling.

### Authoring loop

The recommended inner loop when writing a new component is:

1. **Scaffold**: `druck new component` (or MCP `scaffold_component`) emits boilerplate.
2. **Doctor**: `druck doctor -t <template>` (or MCP `validate_component`) checks exports, slot/param consistency, and token coverage; no document or style needed.
3. **Preview**: `druck preview-component` (or MCP `preview_component`) renders the component in isolation.

Refer to the [examples gallery](examples-gallery.md) for a working set of reference components, and use the [`druckform-authoring` skill](../claude-plugin/skills/druckform-authoring/SKILL.md) when authoring inside a Claude Code session; it encodes the full contract and automates the loop above.

### Scaffold a component

The fastest way to start is `druck new component`. It emits ready-to-edit boilerplate and, because auto-discovery is on (see [§6.3](#63-the-extends-chain)), the new file is **registered automatically**; no `template.yaml` edit required.

```bash
# TypeScript component (default):
druck new component --template acme --name banner --accepts-children

# Declarative YAML:
druck new component --template acme --name banner --format yaml
```

The generated file appears at `<templateDir>/components/banner.ts` (or `.component.yaml`). For TS components the filename stem must match `meta.name` for auto-discovery to pick it up (doctor flags a mismatch). Explicit `template.yaml` entries still override auto-discovered ones for `defaults`/partial overrides/tombstones.

A component file lives under a template's directory and is either auto-discovered (see [§6.3](#63-the-extends-chain)) or registered in that template's `template.yaml` `components:` map.

### 5.1 Declarative component (`*.component.yaml`)

Anatomy:

```yaml
name: infobox                    # component name used in ::: fences
description: "Boxed note with a title and optional body content."
params:
  title:  { type: string, required: true }
  accent: { type: token,  required: false, default: accent }   # token param
slots:
  children: true                 # set true to accept ::: body content
preamble: |                      # injected ONCE before \begin{document} (deduped)
  \newenvironment{infobox}[2]{%
    \par\vspace{0.5em}%
    \noindent{\leavevmode#1\bfseries#2}\par
    \noindent\rule{\linewidth}{0.5pt}\par\smallskip
    \noindent\ignorespaces
  }{%
    \par\vspace{0.5em}%
  }
emits: |                         # the LaTeX template with {{slots}}
  \begin{infobox}{{{accent}}}{{{title}}}
  {{children}}
  \end{infobox}
example: |
  :::infobox{title="Note"}
  Body text, **may contain** nested blocks.
  :::
```

Interpolation rules for `emits`:

| Slot | Param type | Replaced with |
|------|-----------|---------------|
| `{{name}}` | `string` | the value, **escaped** via `escapeTeX` |
| `{{name}}` | `token` | `ctx.token(resolvedTokenName)` → a macro like `\druckAccent` (raw) |
| `{{name}}` | `color` | `ctx.color(resolvedTokenName)` → a bare colour name like `druckAccent` (raw) |
| `{{children}}` | (slots.children) | the pre-rendered child LaTeX (raw) |

Notes:
- A `token` param defaults to its own name if no `default` is given, and **auto-adds that token to `requiredTokens`** (so coverage is checked).
- `{{accent}}` in the example resolves to `\druckAccent`; the triple-brace `{{{accent}}}` is just `{` + `{{accent}}` (a literal LaTeX brace around the macro).
- `string` params are always escaped: safe for arbitrary user input.

### 5.2 TypeScript component (`*.ts`)

A `.ts` component **must export** `schema`, `meta`, `render` (and optionally `preamble`). It is bundled with esbuild and imported at load time.

> **Where a TS component may live.** `zod` and `@druckform/core` are resolved against the installed `@druckform/core` package, not against the component's own directory, so TS components load fine from a standalone external `DRUCKFORM_TEMPLATES_DIR` with no local `node_modules`. Two constraints do apply:
>
> - **Other bare imports stay external.** Only `zod` and `@druckform/core` are bundled in; anything else (`lodash`, say) is left as a runtime import and must be resolvable from the component's location. Standalone template directories should stick to the two blessed imports.
> - **The directory must be writable.** Each component is bundled to a temporary `.druckform-tmp-*.mjs` file beside its source and removed afterwards, so a read-only templates directory (e.g. a `:ro` bind-mount) cannot load TS components. YAML components have neither constraint.

Real example (`templates/report/components/callout.ts`):

```ts
import { Tex, raw } from "@druckform/core";
import type { Component, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  variant: z.enum(["info", "warn", "danger"]).default("info"),
  title: z.string(),
});

export const meta = {
  name: "callout",
  description: "Variant-styled callout box with a title.",
  acceptsChildren: true,
  example: ':::callout{variant="warn" title="Heads up"}\nBody\n:::',
  requiredTokens: ["accent", "warning"],   // checked against the style
};

export const preamble = `\\newenvironment{callout}[2]{%
  \\par\\vspace{0.5em}%
  \\noindent{\\leavevmode#1\\bfseries#2}\\par
  \\noindent\\rule{\\linewidth}{0.5pt}\\par\\smallskip
  \\noindent\\ignorespaces
}{%
  \\par\\vspace{0.5em}%
}`;

export const render: Component<typeof schema> = (params, children, ctx: RenderCtx) => {
  const color = params.variant === "warn" ? ctx.token("warning") : ctx.token("accent");
  return Tex`\begin{callout}{${raw(color)}}{${params.title}}
${raw(children)}
\end{callout}`;
};
```

The render contract:

```ts
type Component<TSchema> = (
  params: TSchema["_output"],   // validated against `schema` before you get it
  children: string,             // pre-rendered child LaTeX (already escaped/processed)
  ctx: RenderCtx,
  element?: BlockElement,        // only set for built-in block:* components (see §7)
) => string;                    // return LaTeX
```

`meta` fields:

```ts
interface ComponentMeta {
  name: string;
  description: string;
  acceptsChildren: boolean;
  example?: string;
  requiredTokens?: string[];    // legacy — prefer tokenRef() (below); still honored & unioned
}
```

#### Declaring token params with `tokenRef` (preferred)

Instead of hand-maintaining `meta.requiredTokens` (which can drift from what you
actually read via `ctx.token()`), declare token params in the schema with `tokenRef`.
The loader **derives** `requiredTokens` from them, so there is a single source of truth:

```ts
import { z, tokenRef } from "@druckform/core";   // tokenRef is exported from the package

export const schema = z.object({
  accent: tokenRef("accent"),   // validates as a string; marks "accent" as required
  title:  z.string(),
});
// no meta.requiredTokens needed — "accent" is derived from the schema and coverage-checked
```

`z` is re-exported from `"@druckform/core"` (the same zod instance the package uses
internally), so `tokenRef` and `z` can come from one import. `import { z } from "zod";`
also works; both point at the same package as long as `zod` is resolvable
(see the external-template-directory note above).

`meta.requiredTokens` still works and is unioned with the derived set, so existing
components (like `callout` above) keep functioning unchanged.

#### Unit-testing a component

Use the `renderComponent` test helper (`tests/helpers/render-component.ts`) to load and render a component in one call, with a default `ctx` you can override:

```ts
import { renderComponent } from "../helpers/render-component.js";

// a block component (pass the typed element payload)
await renderComponent("templates/base/components/block-heading.ts", {}, {
  children: "Title",
  element: { kind: "heading", level: 1 },
}); // → "\\section{Title}"

// a :::-style component (params + children; ctx.frontmatter/token overridable)
await renderComponent("templates/base/components/infobox.component.yaml", { title: "Note" }, {
  children: "Body",
});
```

### 5.3 Escaping & safety (read this before writing LaTeX)

`children` arrives **already processed**. Everything else you splice in is your responsibility. Import helpers from `@druckform/core`:

```ts
import { escapeTeX, Tex, raw, RawTeX, resolveAssetPath } from "@druckform/core";
```

| Helper | Use for |
|--------|---------|
| `escapeTeX(s)` | any raw user string going into LaTeX (escapes `& % _ # $ { } ~ ^ \`) |
| ``Tex`...${x}...` `` | tagged template that auto-escapes interpolations… |
| `raw(x)` / `RawTeX` | …wrap trusted LaTeX (token macros, `children`) so `Tex` does **not** escape it |
| `resolveAssetPath(root, ref)` | resolve an image/asset path; throws on absolute paths or `..` traversal |

Rules of thumb:
- **Never** put a user-supplied `params.*` string into LaTeX without `escapeTeX` (or via `Tex` without `raw`).
- **Do** wrap `children` and `ctx.token(...)` in `raw(...)` inside `Tex` (they're trusted/pre-rendered).
- Images: pass user refs through `resolveAssetPath(assetsRoot, ref)`.

### 5.4 Template-bundled assets (`ctx.asset`, `ctx.templateDir`)

Components and the document shell can reference files that ship inside the
template directory:

- **`ctx.asset(ref)`**: resolves `ref` against the template dir, returns an
  **absolute** path (safe to use directly in `\includegraphics`), and
  auto-converts `.svg` refs to PDF. Requires the `rsvg-convert` binary for SVG
  (the same tool the diagram pipeline uses); a missing binary is a hard error
  (`brew install librsvg` on macOS). Resolution is against the **defining**
  template's dir, i.e. the template that declares the component, which may be
  a parent in the `extends` chain, not necessarily the leaf template being
  rendered. SVG→PDF conversions are memoized per render (same source path never
  reconverted twice).
- **`ctx.templateDir`**: the raw absolute template root, for `\input`, a
  bundled `.sty` file, or fontspec `Path=...`.

Logo in the running header (in the `document` shell):

```ts
return raw(`\\includegraphics[height=8mm]{${ctx.asset("logo.svg")}}`);
```

`ctx.asset` throws if the referenced file doesn't exist under the template dir
(`Template asset not found: '<ref>' (looked in <templateDir>)`) and rejects path
traversal the same way `resolveAssetPath` does for document-relative assets.

### 5.5 Component preambles

Each component may export a `preamble` (LaTeX) injected **once** before `\begin{document}`. Identical preambles across components are **deduplicated** (set-based, trimmed). Put `\usepackage{...}` and environment/macro definitions here. (`minted` is forbidden; tectonic runs without shell-escape.)

### 5.6 Register the component

**Auto-discovery (recommended):** any file dropped in a template's `components/` directory is registered automatically; no `template.yaml` edit needed:

- **TS component** (`*.ts`): registered under the filename stem (e.g. `banner.ts` → `banner`). The stem must equal `meta.name`; `druck doctor` flags a mismatch.
- **YAML component** (`*.component.yaml`): registered under its `name:` field.
- **`block:*` components** are never auto-discovered; they must be registered explicitly.

Explicit `template.yaml` entries always win over auto-discovered files (useful for `defaults:`, partial `extends:` overrides, and tombstones).

**Explicit registration**: needed only when you want to override defaults or use a non-standard path:

```yaml
components:
  callout:
    source: components/callout.ts          # .ts | .js | .mjs | .yaml | .yml
  infobox:
    source: components/infobox.component.yaml
```

The `source` path is **relative to the template's directory**.

---

## 6. Creating & overriding templates

### 6.1 `template.yaml` structure

```yaml
name: <string>                 # required — the template id used everywhere
description: <string>          # optional
extends: <templateName>        # optional — inherit another template's components
style:                         # optional — inline default style, merged down the chain (see §4.5)
  tokens: { colors: { accent: "#2E5AAC" } }
components:
  <componentName>:
    source: <path>             # full definition (new or full override)
    # OR
    extends: <parent>.<comp>   # partial override: keep parent source, only change defaults
    defaults:
      <param>: <value>         # default param values merged down the chain
```

### 6.2 Discovery: bundled vs user templates

```ts
loadAllTemplates(BUNDLED_TEMPLATES, process.env.DRUCKFORM_TEMPLATES_DIR)
```

- **Bundled**: shipped under the package's `templates/` dir (`base`; `report`, which extends it; `examples`; and `consulting`, which extends `base` with `finding`/`impact`/`evidence`/`recommendation`, `findings-summary`, `exec-summary` and `appendix` for client-facing reports).
- **User**: every immediate subdirectory of `$DRUCKFORM_TEMPLATES_DIR` that contains a `template.yaml`.

So to add your own templates without forking the package:

```bash
export DRUCKFORM_TEMPLATES_DIR=/path/to/my-templates
# /path/to/my-templates/acme/template.yaml
# /path/to/my-templates/acme/components/*.ts
druck templates           # → your `acme` template now appears
```

Use `druck new template --name acme --extends base` to scaffold the directory structure automatically.

#### Auto-discovery of components

Within any template directory, druckform scans the `components/` subdirectory and auto-registers files it finds there:

- `*.ts` → registered under the filename stem (stem must equal `meta.name`).
- `*.component.yaml` → registered under the `name:` field declared inside.
- `block:*` names are **never** auto-registered; they require explicit `template.yaml` entries.

Explicit `template.yaml` component entries always take precedence over auto-discovered files, so you can still override `defaults:`, use partial `extends:`, or tombstone (`null`) an auto-discovered component from a parent template.

> **Note for external template directories:** TS components load fine from a standalone external `DRUCKFORM_TEMPLATES_DIR` — `zod` and `@druckform/core` are resolved against the installed `@druckform/core` package, not against the template directory, so no local `node_modules` is needed. See [§5.2](#52-typescript-component-ts) for the two constraints that do apply (other bare imports stay external; the directory must be writable).

### 6.3 The `extends` chain

Templates linearize **root → leaf** (cycles are detected and rejected). Components merge as the chain is walked:

- `source:` present → **replaces** the parent's component entirely.
- `extends: parent.comp` + `defaults:` → **keeps the parent's source**, merges defaults (child wins).
- not mentioned → **inherited as-is**.

Real example: `report` extends `base`:

```yaml
# templates/report/template.yaml
name: report
description: "Report template — extends base, defaulting infobox's accent to the warning token."
extends: base
components:
  infobox:                      # partial override: reuse base.infobox,
    extends: base.infobox       # just change its default accent token
    defaults:
      accent: warning
```

Result: `report` has everything in `base` (all `block:*`, `callout` and its aliases, `figure`, `ref`, …) and its `infobox` defaults `accent` to `warning`.

**`extends: <template>.<component>` names a component, not necessarily the same one.** The right-hand side is resolved by looking up `<component>` in `<template>`'s own component table — so it can point at a *different* component than the entry's own key. This is how `base`'s aliases are declared: `note`, `tip`, `warning`, `danger` and `infobox` are all separate entries that each `extends: base.callout` with a different `variant` default:

```yaml
# templates/base/template.yaml (excerpt)
components:
  callout:
    source: components/callout.ts
  warning:                       # a different name than the target
    extends: base.callout        # …resolves the `callout` entry, not `warning`
    defaults: { variant: warn }
```

The target must be declared **earlier in the same file** (or inherited from a parent template) — `callout` above `warning`, not below it. A target that resolves to nothing (a typo, or a component removed with `<name>: null`) is a load-time error, not a silent no-op.

**An alias follows its target to the end of the chain.** Aliases are resolved after every template in the chain is merged, so a child template that overrides `callout` (with `source:` or a file in its `components/` directory) gets its own callout behind `note`, `tip`, `warning`, `danger` and `infobox` too, with each alias's `variant` default kept. There is no need to re-declare the aliases. Defaults merge target → alias; re-declaring an alias in a child merges its new defaults over the inherited alias's. A child that gives an alias its own `source:` replaces it outright. Removing the target (`callout: null`) removes only the name `callout`: aliases that point at it keep the implementation they resolved to at that point, so `note`, `warning` and the others keep working. A same-name entry (`infobox: extends base.infobox`) refines whatever `infobox` currently is, so `report`'s `infobox` keeps following `callout` as well.

### 6.4 Two ways to override

| Goal | Mechanism | Example |
|------|-----------|---------|
| Change only default params of an inherited component | `extends: parent.comp` + `defaults:` | `report`'s `infobox` |
| Replace a component's implementation | `source:` (new file, same name) | `fancy`'s `block:table` |
| **Remove** an inherited component | `<name>: null` (tombstone) | `infobox: null` |

Removing an inherited component:

```yaml
# template.yaml — drop base's infobox entirely from this template
extends: base
components:
  infobox: null
```

Components present in `base` but not mentioned by the child are inherited 1:1.
Nulling a built-in `block:*` component is **rejected at load time**; those are
required by the Markdown renderer.

Full-override example: `fancy` swaps how tables render:

```yaml
# template.yaml
name: fancy
description: "Test template overriding block:table"
extends: base
components:
  "block:table":
    source: components/block-table.ts
```

```ts
// components/block-table.ts  — replaces the default GFM table renderer
import { z } from "zod";
import type { BlockElement, RenderCtx } from "@druckform/core";

export const schema = z.object({});
export const meta = { name: "block:table", description: "fancy table", acceptsChildren: false };

export function render(_p: unknown, _c: string, _ctx: RenderCtx, element?: BlockElement): string {
  if (!element || element.kind !== "table") return "";
  return `%FANCYTABLE rows=${element.rows.length}`;   // your own LaTeX here
}
```

Now any document rendered with `--template fancy` uses your table renderer; everything else falls through to `base`.

### 6.5 Overriding the document shell (page layout)

The whole LaTeX wrapper (document class, geometry, headers/footers, title block) is itself an overrideable component named **`document`** (reserved; shipped by `base`; not invocable from the document body). Override it like any component to control page layout.

A `document` override receives a typed `DocumentLayout` payload (the 4th render arg) and must mark where the body goes:

```ts
// components/document.ts  (registered as `document` in your template.yaml)
import { z } from "zod";
import type { BlockElement, DocumentLayout, RenderCtx } from "@druckform/core";

export const schema = z.object({});
export const meta = { name: "document", description: "A4 + headers", acceptsChildren: true };

export function render(_p: unknown, _c: string, _ctx: RenderCtx, el?: BlockElement | DocumentLayout): string {
  if (!el || el.kind !== "document") return "DRUCKFORM_BODY";
  return [
    el.stylePreamble,          // compiled style (raw) — already applies page setup via \geometry{…}
    el.componentPreamble,      // deduped component preambles (raw)
    "\\usepackage{fancyhdr}\\pagestyle{fancy}",
    "\\begin{document}",
    "DRUCKFORM_BODY",          // ← required: where the rendered body is spliced
    "\\end{document}",
  ].join("\n");
}
```

Declarative form: same slots, raw:

```yaml
name: document
params: {}
slots: { children: false }
emits: |
  {{stylePreamble}}
  {{componentPreamble}}
  \begin{document}
  {{body}}
  \end{document}
```

**Engine-core split (important):** the composer always emits `\documentclass{…}` and the non-overridable engine packages (`fontspec`, `xcolor`, `graphicx`, `geometry`, `hyperref`, `ulem`) **before** your shell. These are output-correctness requirements (fonts, colors, images, page setup, links, strikethrough), so a custom `document` can't break them by omission. Your shell owns everything after: it **chooses** the documentclass value (via the payload / a param) but does **not** emit the literal `\documentclass` line, and it places the style/component preambles, page setup, title block, and the `DRUCKFORM_BODY` marker. A shell that omits the body marker is rejected at compose time.

`geometry` is loaded **bare** (no options) as part of the engine core; page size and margins are applied afterwards via `\geometry{…}`, compiled from the style's `page` tokens (see [§4.1](#41-anatomy)/[§4.2](#42-what-each-token-compiles-to)). A shell wanting different page setup than the style tokens provide should call `\geometry{...}` itself — never `\usepackage[...]{geometry}` again, which raises LaTeX's "Option clash for package geometry" because the package is already loaded. `druck doctor` flags this (see [§10 Common errors](#common-errors)).

#### Landscape hook

The engine core defines `\druckLandscapeHook` as empty. It runs right after `\begin{landscape}` of every `:::landscape` block. A template or document shell can redefine it, for example to drop the header and footer on landscape pages:

```latex
\renewcommand{\druckLandscapeHook}{\thispagestyle{empty}}
```

#### Page breaking of tables

Base tables use `xltabular` and break across pages. A template that overrides `block:table` decides page breaking for itself: nothing in the engine forces a table to break or to stay together.

### 6.6 Validate a template with `druck doctor`

Before rendering, run `druck doctor -t <name>` to validate all components and config in a template without needing a document or style file:

```bash
druck doctor --template acme
druck doctor --template acme --json   # machine-readable LintContract
```

`doctor` resolves the full `extends` chain and checks:

- **Missing exports**: every registered `.ts` component exports `schema`, `meta`, and `render`.
- **Declarative slot/param mismatches**: every `{{slot}}` in a declarative component's `emits` refers to a declared param or `children`; unused params are flagged too.
- **Token drift**: `meta.requiredTokens` entries that are never referenced by `ctx.token()` or a `tokenRef` param in the schema (possible dead declarations or renamed tokens).
- **Unescaped param interpolation**: TS components that splice `params.*` strings directly into LaTeX without `escapeTeX` or `Tex`.
- **Document-shell body marker**: a `document` override that doesn't emit `DRUCKFORM_BODY` in its output (caught without running tectonic).

`doctor` exits zero and prints nothing when all checks pass. Any finding exits non-zero. Use it as a lightweight authoring gate in CI or before handing a template off to others.

---

## 7. Built-in block elements (GFM)

GFM block-level Markdown is rendered by built-in components in the **`base`** template under the reserved **`block:`** namespace. Because they're ordinary components, **any template can override them** through the `extends` chain (as in [§6.4](#64-two-ways-to-override)).

| Component | Renders | Default preamble |
|-----------|---------|------------------|
| `block:heading` | `#`…`######` → `\section`…`\subparagraph` | none |
| `block:list` | bullet / ordered / **task** lists | `amssymb` |
| `block:table` | GFM tables w/ alignment, caption, widths, `.compact`/`.numeric` → `tabularx` + `booktabs` | `tabularx`, `booktabs`, `array`, `capt-of` |
| `block:blockquote` | `>` → `quote` | none |
| `block:codeblock` | fenced code → `lstlisting` | `listings` |
| `block:image` | `![alt](src)` → `\includegraphics` | `adjustbox` |
| `block:hr` | `---` → `\rule` | none |

`block:image` resolves each Markdown image `src` against the document's **assets
root** (the `--assets <dir>` CLI flag, default `"."`; see the [CLI reference](#cli-reference),
or the ZIP bundle's `assets/` dir over MCP) to an absolute path via `resolveAssetPath`
before emitting `\includegraphics`. It also caps the image height at
`\druckImageMaxHeight` (default `0.82\textheight`, overridable per-document or
per-image via `maxheight=<n>` in the image title; see [§3.4](#34-diagrams)).

### 7.1 The `element` payload

Block components receive the 4th `render` arg, a typed `BlockElement`:

```ts
type BlockElement =
  | { kind: "table"; alignments: Array<"left"|"center"|"right"|null>;
      header: string[]; rows: string[][];           // cells = pre-rendered inline LaTeX
      attrs: { caption?: string;                    // pre-rendered inline LaTeX
               id?: string;                         // raw; label as tab:<sanitizeLabelId(id)>
               widths?: number[];                   // only when valid
               classes: string[] } }                // always present
  | { kind: "codeblock"; language: string | null; code: string }
  | { kind: "list"; ordered: boolean; start: number | null;
      items: Array<{ content: string; task: "checked" | "unchecked" | null }> }
  | { kind: "heading"; level: number; id?: string } // text comes via `children`; id = LaTeX label
  | { kind: "blockquote" }                          // content via `children`
  | { kind: "image"; src: string; alt: string; title: string | null }  // src already resolved
  | { kind: "hr" };
```

The table `attrs` come from the attribute line after the table (`{caption="..." #id widths="1,3" .compact}`, see `docs/authoring.md`). An override that ignores `attrs` simply renders no caption. Frontmatter `lang` (babel, one of `en de fr es it nl`) is emitted by the composer for every template; a template that loads babel or polyglossia itself conflicts with it. `figure-numbering: section` emits `\counterwithin{figure}{section}` and `\counterwithin{table}{section}` after the engine core.

Pattern for a block override: guard on `kind`, fall back gracefully:

```ts
export function render(_p, children, _ctx, element?: BlockElement): string {
  if (!element || element.kind !== "heading") return children;
  const cmd = ["section","subsection","subsubsection","paragraph","subparagraph","subparagraph"][element.level - 1] ?? "paragraph";
  const label = element.id ? `\\label{${element.id}}` : "";
  return `\\${cmd}{${children}}${label}`;
}
```

`element.id` is the heading's LaTeX label (`sec:<n>`). The base `block:heading` emits `\label{id}`; a template that overrides `block:heading` must emit `\label{element.id}` too, or links and `:ref{kind=section}` to those headings break. `druck doctor` warns when a TS/JS override's source never reads `element.id`.

### 7.2 Reserved namespace rules

- User templates **may override** the seven known `block:*` names.
- User templates **may not invent** new `block:*` names; loading throws:
  `… uses the reserved 'block:' namespace for unknown component 'block:foo'`.
- Need a new block-ish component? Give it an ordinary name (no `block:` prefix) and use it via a `:::` fence.

---

## 8. Worked example: a custom template end-to-end

```bash
mkdir -p ~/druck-templates/acme/components
export DRUCKFORM_TEMPLATES_DIR=~/druck-templates
```

`~/druck-templates/acme/template.yaml`:

```yaml
name: acme
description: "ACME house style."
extends: base
style:                      # inline house style, merged over base (see §4.5)
  tokens:
    colors: { accent: "#0A7" }
components:
  "block:table":            # override GFM tables with a branded look
    source: components/block-table.ts
  banner:                   # add a new component used via ::: banner
    source: components/banner.component.yaml
```

`~/druck-templates/acme/components/banner.component.yaml`:

```yaml
name: banner
description: "Full-width title banner."
params:
  title: { type: string, required: true }
  bg:    { type: color,  required: false, default: accent }
slots:
  children: false
preamble: |
  \usepackage{tcolorbox}
emits: |
  \begin{tcolorbox}[colback={{bg}},colframe={{bg}},title={{title}}]\end{tcolorbox}
```

Lint and render: no `--style` needed (the template carries its own; pass `--style` only to override):

```bash
druck lint   -t acme --in doc.md
druck render -t acme --in doc.md --out acme.pdf
druck render -t acme --in doc.md --style client-brand.yaml --out acme.pdf   # optional override
```

(Remember: a `token`- or `color`-typed param like `bg: accent` makes `accent` a *required* token; the effective style must define `colors.accent`.)

---

## 9. Contracts & types

All `--json` / MCP outputs share `schemaVersion: "1"`.

```ts
interface Finding { severity: "error" | "warning"; component: string; message: string; line?: number; }

interface TemplatesContract  { schemaVersion: "1"; templates: Array<{ name; extends: string|null; origin: "bundled"|"user"; description? }>; }
interface ComponentsContract { schemaVersion: "1"; template: string; components: Array<{ name; description; params; acceptsChildren; example?; source: string; acceptsElement: boolean; form: "inline" | "leaf" | "container"; contractVersion: string }>; }
interface LintContract       { schemaVersion: "1"; ok: boolean; findings: Finding[]; }
interface RenderContract     { schemaVersion: "1"; status: "ok"|"error"; pdf: string|null; error?: { summary; findings: Finding[] }; }
```

SDK surface importable from `@druckform/core` (for TS components):

```ts
// values
import { escapeTeX, Tex, raw, RawTeX, resolveAssetPath, z, tokenRef } from "@druckform/core";
// types
import type {
  Component, ComponentDef, ComponentMeta, RenderCtx, BlockElement, DocumentLayout,
  StyleConfig, StyleTokens, Finding,
  ResolvedTemplate, LintContract, RenderContract, TemplatesContract, ComponentsContract,
} from "@druckform/core";
```

(`FontSpec` is a type used inside `StyleTokens`/`StyleConfig` but is not itself
re-exported from `@druckform/core`; reference it structurally as `{ name: string; options?: string }` or via `NonNullable<StyleTokens["fonts"]["main"]>` (the bare `StyleTokens["fonts"]["main"]` includes `| undefined`).)

---

## 10. Reference

### Environment variables

| Var | Default | Purpose |
|-----|---------|---------|
| `DRUCKFORM_TEMPLATES_DIR` | none | extra dir scanned for **user** templates |
| `DRUCK_ENGINE` | `auto` | execution engine for `render` and `preview-component`: `local`, `docker`, or `auto` (probes for tools; uses Docker if any are missing) |
| `DRUCK_DOCKER_IMAGE` | `ghcr.io/druckform/druckform:<version>` | Docker image override (where `<version>` is the installed @druckform/core package version) |
| `DRUCK_DOCKER_PLATFORM` | none | force the container platform when relaying to Docker (e.g. `linux/amd64`); passed as `docker run --platform` |
| `DRUCKFORM_JOBS_DIR` | `/work/jobs` | MCP job working dirs |
| `DRUCKFORM_MAX_JOBS` | `10` | MCP max concurrent jobs |
| `DRUCKFORM_HTTP_PORT` | `0` (OS-assigned ephemeral) | MCP HTTP port. Default `0` gives each instance its own free port (no clashes between concurrent Claude instances). Set a fixed value only when you need determinism (CI, docker port mapping). |
| `DRUCKFORM_HTTP_BIND` | `0.0.0.0` | MCP HTTP bind host |

### Token → LaTeX mapping

| Style key | LaTeX | Required-token name |
|-----------|-------|---------------------|
| `colors.<name>` | `\definecolor{druck<Name>}` + `\druck<Name>` switch | `<name>` |
| `fonts.main` | `\setmainfont{...}` | `fontMain` |
| `fonts.mono` | `\setmonofont{...}` | `fontMono` |
| `spacing.<name>` | `\newlength{\druck<Name>}` + `\setlength` | `<name>` |

### Preamble assembly order (the generated `.tex`)

```
\documentclass{article}
\usepackage{fontspec}
\usepackage{xcolor}
\usepackage{graphicx}
\usepackage{geometry}       % loaded bare — page size/margins applied below via \geometry{…}
\usepackage{hyperref}
\usepackage[normalem]{ulem}
<style preamble>            % from compileStyle(style.yaml); includes \geometry{…}
<component preambles>       % deduped union of every used component's `preamble`
\begin{document}
<body>
\end{document}
```

### Common errors

| Symptom | Cause | Fix |
|---------|-------|-----|
| `Missing required style token 'X'` | component needs token `X` not in style | add it to `style.yaml` (fonts → `fontMain`/`fontMono`) |
| `Unknown component 'foo' at line N` | `::: foo` not in resolved template | check name / template / `extends` |
| `reserved 'block:' namespace … unknown component` | user template defined a non-builtin `block:*` | rename without the `block:` prefix |
| `Component X extends unknown parent` | `extends: base.X` but parent has no `X`, or the target isn't declared earlier in the file | fix the `extends` target, reorder the entries, or add a `source` |
| LaTeX `Option clash for package geometry` | a `document` shell (or component) loads geometry with options, e.g. `\usepackage[a4paper,margin=2.5cm]{geometry}` — the engine core already loaded it bare | replace the package load with `\geometry{...}`; `druck doctor` reports this without needing to compile |
| LaTeX failure w/ source line | bad LaTeX from a component / missing package | add `\usepackage{...}` to the component `preamble` |
| garbled special chars in output | unescaped user string in a TS component | wrap in `escapeTeX(...)` or use `Tex` without `raw` |
```
