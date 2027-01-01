# Druckform: Developer & Extension Guide

> Convert Markdown (+ composable components) into styled PDFs via LaTeX.
> This guide covers the full developer surface: the CLI, and how to author **styles**, **components**, and **templates**, including how to override built-in behavior.

---

## 0. Mental model

```
document.md ──► parse ──► AST ──► compose ──► document.tex ──► tectonic ──► out.pdf
   (+ ::: fences)                    ▲   ▲
                                     │   └── style.yaml  → LaTeX preamble (colors/fonts/spacing)
                                     └────── template    → components that render AST nodes
```

The `druck` CLI is the interface for local rendering, scripting, CI, and authoring/debugging templates; the Claude Code skill shells out to it.

The render pipeline (`druck render` calls `renderDocument`):
1. Find the project, if there is one, and resolve the template (walk the `extends` chain, add the kits of the document's `use:` and the project's components, merge components).
2. Merge the styles, **check token coverage** (fails fast, before LaTeX).
3. Parse `document.md` into an AST.
4. Pre-render diagram fences (mermaid/plantuml → PDF images).
5. Compose `.tex`: preamble (packages + style + component preambles) + body.
6. Run `tectonic` (no shell-escape, `minted` is forbidden; in Docker under Landlock, see the README).
7. On LaTeX failure, map errors back to source lines via a source map.

---

## 1. Quick start (CLI)

```bash
# List templates and a template's components
druck templates
druck components --template base

# Validate before rendering (cheap; catches unknown components, missing params, missing tokens)
druck lint document.md

# Render to PDF: writes document.pdf next to the document
druck render document.md

# The same with everything named
druck render document.md \
  --template report \
  --style   style.yaml \
  --assets  ./assets \
  --out     out.pdf
```

A `druckform.yaml` sets the template and the style for a whole folder and makes room for your own templates and components. See [Projects](authoring.md#projects) in the authoring guide.

### CLI reference

| Command | Required | Optional flags | Output |
|---------|---------------|----------------|--------|
| `druck templates` | none | `--json` | template list |
| `druck components` | `--template/-t` | `--use` (kits), `--json` | resolved components for a template |
| `druck kit list` | none | `--json` | available kits (see [§5.7](#57-kits)) |
| `druck lint [document]` | the document | `--template/-t` (else from the frontmatter, the project or `base`), `--style`, `--json` | `LintContract` |
| `druck doctor` | `--template/-t` | `--use` (kits), `--json` | `LintContract` |
| `druck render [document]` | the document | `--template/-t` (else from the frontmatter, the project or `base`), `--style` (overrides the style of the template and the project), `--out` (default: next to the document, with `.pdf`), `--assets` (default: the document's folder), `--engine local\|docker\|auto` (default `auto`), `--json` | `RenderContract` + PDF on disk |
| `druck preview-component` | `--template/-t`, `--name`, `--out` | `--use` (kits), `--params` (JSON), `--children`, `--style`, `--engine local\|docker\|auto` (default `auto`), `--watch`, `--json` | `RenderContract` + PDF on disk |
| `druck new component` | `--name`; outside a project also `--template` | `--template`, `--format ts\|yaml` (default `ts`), `--accepts-children` | emits component boilerplate under the template's `components/` dir (outside a project under `./templates/<template>/`, the layout of a kit folder), without `--template` under the project's |
| `druck new template` | `--name` | `--extends` | emits `template.yaml` boilerplate in `templates/<name>/` of the project; outside a project it fails and says to run it in a project or to create a kit with `druck kit new`. Without `--extends` it extends `base` |

`--json` makes every command emit a stable machine-readable contract (see [§8](#8-contracts--types)). `render`/`lint`/`preview-component` exit non-zero on findings.

`render` and `lint` also take the document as `--in <file>`, but not both ways at once.

`render` and `lint` read the kits from the document's `use:`. The commands without a document take `--use <kit>`: names separated by commas, or the option several times. `--use` has no prefixes.

#### Preview a component

`druck preview-component` renders a single component; no full document required. It synthesizes the directive in the component's own `form` (inline `:name[…]{…}`, leaf `::name[…]{…}`, or container `:::name{…} … :::`, from `meta.form`), so the preview exercises the same render path a real document would. It does not target `block:*` built-ins or the `document` shell (renderer-internal). It is the fastest authoring feedback loop for component authors.

It cannot preview the `document` shell or `block:*` overrides in isolation, both
are renderer-internal and are never invoked as a `:::` block (see [§5.5](#55-overriding-the-document-shell-page-layout)
and [§6](#6-built-in-block-elements-gfm)). Iterate on those with a full `druck render`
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

> **Token check happens before LaTeX.** If a component declares `requiredTokens` your style doesn't provide, `render` exits with an error finding and never invokes tectonic. See [§3.4](#34-token-coverage-the-one-gotcha).

### 1.1 Execution engines

`druck render` and `druck preview-component` choose where the render actually runs:

- `--engine local`: spawn `tectonic`/`rsvg-convert`/`mmdc`/`java` directly on this machine.
- `--engine docker`: relay the same invocation into a Docker container.
- `--engine auto` (default): probe for the four local tools; if **all** are found, run locally; if **any** are missing, relay to Docker automatically.

The `DRUCK_ENGINE` environment variable (`local`/`docker`/`auto`) sets the same choice and is used whenever `--engine` is not passed; `--engine` wins if both are set.

The Docker image defaults to `ghcr.io/druckform/druckform:<cli-version>` (the installed `@druckform/core` package's own version) and can be overridden with `DRUCK_DOCKER_IMAGE`. The image is published multi-arch (linux/amd64 + linux/arm64), so it runs natively on Apple Silicon; set `DRUCK_DOCKER_PLATFORM` (e.g. `linux/amd64`) to force a specific platform when relaying.

In `auto` mode, a boot report (which of `tectonic`/`rsvg-convert`/`mmdc`/`java` were found, their resolved paths, and which engine was picked) is printed to **stderr**. This keeps `--json` output on stdout machine-readable even when the auto-probe runs.

**Identity mounts:** when relaying to Docker, druckform bind-mounts the current working directory, the parent directories of the document, `--out` and `--style`, the `--assets` directory, the project folder and the folder of the project's style file (if it exists) at the **same absolute path** inside the container as outside, and runs with the current directory as `-w` (working directory). Relative paths on the command line and in `druckform.yaml` therefore resolve the same way whether the render happens locally or in the container; no path rewriting needed.

This engine selection applies **only** to `render` and `preview-component`. All other commands (`templates`, `components`, `kit list`, `lint`, `doctor`, `new`) always run locally.

---

## 2. Document format

Standard Markdown, plus component directives via `:::` fences.

### 2.1 Components in the document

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

Attribute values live in the `{...}` block on the fence line. Run `druck components -t <template>` to see each component's exact params, whether it `acceptsChildren`, and a working `example`.

### 2.2 Directive components (inline / leaf / container)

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

An inline/leaf/container name that resolves to no registered component in the active template is a hard error in `lint` and `render` (`Unknown component '<name>'`, with file and line); there's no silent passthrough. Both report all unknown names at once, and name the kit when an available one has the component.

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

### 2.3 GFM block elements

Full GitHub Flavored Markdown is rendered by built-in `block:*` components (see [§6](#6-built-in-block-elements-gfm)): headings, lists (incl. nested + task lists), tables with alignment, blockquotes, fenced code, images, links/autolinks, strikethrough, horizontal rules.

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

### 2.4 Diagrams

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

PlantUML skins: put a `.puml` file next to `style.yaml` and reference it there via `diagrams.plantuml.skinRef`.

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

### 2.5 Frontmatter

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

`druck lint` reports missing required frontmatter; schema `default`s are applied before components see the values. A field can't be named `use`, because that key names the document's kits ([§5.7](#57-kits)). The frontmatter schema **merges down the `extends` chain** (like style). `ctx.frontmatter` values are strings.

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
- `keyOf(content, key?)`: the headword for a term: `key` when given, otherwise the plain text of the Markdown `content` (`ctx.directiveContent`), trimmed and whitespace-collapsed.
- `lookup(key)`: the entry for a headword, or `undefined`.
- `use(key, plain)`: records one use; returns `{ first, label? }`. `first` is true for the first non-plain use, in source order; `label` is set on that use when the entry has a `useLabel`.
- `claimTargets()`: true on the first call only; the first `::glossary` owns the link targets.

`emptyGlossaryView()`, exported from `@druckform/core`, gives an inert view. `RenderCtx.glossary` is required, so a hand-built `RenderCtx` (for example in a component test) needs `glossary: emptyGlossaryView()`.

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
a real shell must still emit `el.componentPreamble` per [§5.5](#55-overriding-the-document-shell-page-layout).)

### 2.6 Cross-references (`figure` / `ref`)

Markdown links between files and `:ref{kind=section}` are resolved by the engine, not by a component: it assigns every heading a label and passes it to `block:heading` as `element.id` (see [§6.1](#61-the-element-payload)). With frontmatter `xref-page: "true"`, internal links are followed by ` (\druckPageRefText~\pageref{...})`; the engine defines `\druckPageRefText` as `p.` and a template preamble can `\renewcommand` it. Authoring syntax is in `docs/authoring.md`.

Inside a component, `ctx.resolveSection(target)` returns the LaTeX label of the heading that `target` (`id`, `file.md#id` or `file.md`) points to, resolved relative to the file being rendered, or `undefined`. For an inline directive, `ctx.directiveContent` holds the raw `[content]` text (the `ref` component uses both). Code that builds its own `RenderCtx` must supply `resolveSection`.

`ref` (`templates/base/components/ref.ts`) is the inline cross-reference: `:ref[arch]` emits `\ref{fig:arch}`. `kind` names the **reference type**, the part before the colon; without it the type is `fig`.

#### Reference types

A component that writes a label declares its own type. There is no list to extend:

| | Declares the type | Writes the label |
|---|---|---|
| TypeScript | `meta.ref: "clause"` | `ctx.label(params.id)` |
| YAML | `ref: clause` | `{{label}}`, built from the param `id` |

```yaml
# components/clause.component.yaml
name: clause
description: "A numbered clause."
ref: clause
params:
  id:    { type: string, required: true }
  title: { type: string, required: true }
slots:
  children: true
preamble: |
  \newcounter{acmeclause}
emits: |
  \par\medskip\refstepcounter{acmeclause}\label{{{label}}}%
  \noindent\textbf{\theacmeclause\enspace {{title}}}\par
  {{children}}
```

```markdown
:::clause{id="liability" title="Liability"}
Each party is liable for damage it causes.
:::

See clause :ref[liability]{kind=clause}.
```

- The label is `<type>:<id>`. The id goes through `sanitizeLabelId` (`@druckform/core`), on both sides, so `ref` finds it even if the id contains characters LaTeX can't use in a label.
- `ctx.label` throws in a component without a type. `{{label}}` does the same, and `druck doctor` reports it. Without an `id`, `{{label}}` is empty.
- `ctx.refTypes` lists the types in this render: those of all components plus `fig`, `tab` and `section`, which druckform writes itself. `:ref` with another `kind` is an error in `lint` and `render` that lists them. `druck components --json` shows a component's type as `ref`.
- A component that overrides another one and declares no type keeps the type of the original. A template's override of a kit's component always keeps the kit's type.
- Under a kit prefix the type gets the prefix too (`kind=acme-clause`), and `ctx.label` and `{{label}}` include it. A component never writes the type itself.

**Older templates.** Before reference types, components wrote labels like `\label{finding:…}` themselves, and a template added kinds with a `ref` component of its own. Now `:ref{kind=finding}` is an error unless a component declares the type. To update such a template:

1. Declare the type in each component that writes a label: `meta.ref: "finding"`, or `ref: finding` in YAML.
2. Replace the fixed label with `ctx.label(params.id)`, or `\label{{{label}}}` in YAML.
3. Remove your own `ref` component. The one from `base` finds every declared type.

If your `ref` only looks different, you can keep it. With the old `z.enum([...])` for `kind`, `druck doctor` rejects it and it can't find new types. Accept any string and check it yourself:

```ts
// schema
kind: z.string().default("fig"),

// first lines of render
if (!ctx.refTypes.includes(params.kind)) {
  throw new Error(`Unknown reference type '${params.kind}'; known types: ${ctx.refTypes.join(", ")}`);
}
```

`\ref` prints the number of the last `\refstepcounter`. A component without a counter has to set the printed text itself: `finding` of the consulting kit puts its id into `\@currentlabel`, so `:ref[F-01]{kind=finding}` prints `F-01`. See `components/finding.ts` in the [consulting kit's repository](https://github.com/druckform/consulting-kit).

---

## 3. Styles (`style.yaml`)

A style is **pure design tokens**. The compiler turns tokens into a LaTeX preamble; components reference tokens by name; they never hard-code colors.

### 3.1 Anatomy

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
  plantuml: { skinRef: "skin.puml" }   # path relative to this file
```

`tokens` is required. `diagrams` is optional. Colors must be `#RRGGBB`.

### 3.2 What each token compiles to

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

### 3.3 How components reference tokens

At render time components get a `RenderCtx`:

```ts
interface RenderCtx {
  token(name: string): string;   // "accent" → "\\druckAccent"  (the macro NAME)
  color(name: string): string;   // "accent" → "druckAccent"  (the colour name)
  style: StyleTokens;            // raw values: { colors, fonts, spacing }
  frontmatter: Record<string, string>;   // document frontmatter, defaults applied
  templateDir: string;           // absolute root dir of the defining template
  asset(ref: string): string;    // resolve a template-bundled file to an absolute path
  profile: "client" | "internal"; // effective visibility profile of this render
  includeDrafts: boolean;        // true when draft content is rendered
  label(id: string): string;     // "<type>:<id>" of this component's reference type
  refTypes: readonly string[];   // types that `:ref` accepts in this render
  permissions: {                 // what this component may use in this run (see §4.7)
    network: boolean; readProject: boolean; writeProject: boolean; programs: boolean;
    env: string[];
  };
  // … resolveSection, glossary and others, see §2.5 and §2.6
}
```

`label` and `refTypes` are required since component contract version `3`: code that builds its own `RenderCtx`, for example in a test, must supply them. `profile` and `includeDrafts` are required fields: code that builds its own `RenderCtx` must supply them. Hidden content (`audience`, `draft`, `:::internal`) is removed before components run, so a component only needs `ctx.profile` to vary its own output (for example an "Internal" running header). `composeDocument` takes an optional trailing `visibility` argument (default `client`, drafts hidden); callers must pre-filter the tree with `filterVisible`.

Reserved names: the directives `raw`, `include`, `internal` and `draft` cannot be component names, and the params `audience` and `draft` cannot be declared in a component schema (the engine removes them before the component sees its params; `druck doctor` reports an error). A registration's `defaults` may set them (for an always-internal alias); the directive's own attributes win, and an invalid `audience` there is an error in `render`, `lint` and `druck doctor`. `todo` and `todo-summary` are engine-managed by identity (`meta.name`): a template's own `todo` or an alias of it renders nothing in `client` and is a lint error there. `filterVisible(nodes, visibility, components?)` takes the resolved components so defaults and todo aliases count. A template with its own `document` shell does not get the base watermark: add the frontmatter `watermark` text yourself, only when `ctx.profile === "internal"`.

(`frontmatter`, `templateDir`, and `asset` are covered in [§2.5](#25-frontmatter)
and [§4.4](#44-template-bundled-assets-ctxasset-ctxtemplatedir).)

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

### 3.4 Token coverage (the one gotcha)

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

### 3.5 Where style comes from (template style + optional overrides)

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
base.style  →  …each template in the extends chain…  →  leaf.style  →  style of the project  →  --style
```

- Styles **merge down the `extends` chain** (per-token; child wins), exactly like component defaults.
- The `style` in `druckform.yaml` ([Projects](authoring.md#projects)) and the `--style` file are **optional**. They merge on top of the template's style in this order. Without them you get the template's own style.
- Token coverage (§3.4) runs against the **fully merged** effective style.

```bash
druck render doc.md -t report                      # template's style
druck render doc.md -t report --style brand.yaml   # brand.yaml overrides
```

---

## 4. Creating a component

Two kinds. **Use declarative YAML** for simple "wrap children in an environment" components; **use TypeScript** when you need logic, enums, computed values, or asset handling.

### Authoring loop

The recommended inner loop when writing a new component is:

1. **Scaffold**: `druck new component` emits boilerplate.
2. **Doctor**: `druck doctor -t <template>` checks exports, slot/param consistency, and token coverage; no document or style needed.
3. **Preview**: `druck preview-component` renders the component in isolation.

Refer to the [examples gallery](examples-gallery.md) for a working set of reference components, and use the [`druckform-authoring` skill](../claude-plugin/skills/druckform-authoring/SKILL.md) when authoring inside a Claude Code session; it encodes the full contract and automates the loop above.

### Scaffold a component

The fastest way to start is `druck new component`. It emits ready-to-edit boilerplate and, because auto-discovery is on (see [§5.3](#53-the-extends-chain)), the new file is **registered automatically**; no `template.yaml` edit required.

```bash
# TypeScript component (default):
druck new component --template acme --name banner --accepts-children

# Declarative YAML:
druck new component --template acme --name banner --format yaml

# For all documents of the project, whatever their template:
druck new component --name signature --format yaml
```

The generated file appears at `<templateDir>/components/banner.ts` (or `.component.yaml`), without `--template` in the project's `components/`. A TS component is registered under its filename stem, so keep `meta.name` the same. Explicit `template.yaml` entries still override auto-discovered ones.

A component file lives under a template's directory and is either auto-discovered (see [§5.3](#53-the-extends-chain)) or registered in that template's `template.yaml` `components:` map. A file in a project's `components/` is always auto-discovered; its name must be new, see [Components of a project](authoring.md#components-of-a-project).

### 4.1 Declarative component (`*.component.yaml`)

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
| `{{label}}` | (`ref:` and a param `id`) | the component's label, e.g. `clause:liability` (raw), see [§2.6](#26-cross-references-figure--ref) |

Notes:
- A `token` param defaults to its own name if no `default` is given, and **auto-adds that token to `requiredTokens`** (so coverage is checked).
- `{{accent}}` in the example resolves to `\druckAccent`; the triple-brace `{{{accent}}}` is just `{` + `{{accent}}` (a literal LaTeX brace around the macro).
- `string` params are always escaped: safe for arbitrary user input.

### 4.2 TypeScript component (`*.ts`)

A `.ts` component **must export** `schema`, `meta`, `render` (and optionally `preamble`). It is bundled with esbuild and imported at load time. A component of a project or of a kit you add runs in a restricted process with the permissions its owner declares ([§4.7](#47-permissions-what-component-code-may-do)). Files ending in `.js` and `.mjs` count as code too.

> **Imports.** druckform bundles each component in memory; no file is written next to it, so a read-only folder works.
>
> - `zod` and `@druckform/core` come from the installed `@druckform/core`, so no local `node_modules` is needed.
> - Node built-ins (`node:fs`, `fs`, …) stay as imports. The permissions decide at run time what they may do.
> - Every other import is bundled with the component, but only if its file lies inside the **bundling limit**: the project folder for a project (so shared helpers and the project's own `node_modules` work), and the kit folder for a kit. A file outside it, also through a symlink, is an error that names the import or package. A kit therefore bundles its libraries or ships them inside its folder.
>
> The bundled templates are loaded in-process, as before.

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
  element?: BlockElement,        // only set for built-in block:* components (see §6)
) => string;                    // return LaTeX
```

`meta` fields:

```ts
interface ComponentMeta {
  name: string;
  description: string;
  acceptsChildren: boolean;
  form?: "inline" | "leaf" | "container";   // default "container"
  ref?: string;                 // reference type of the labels it writes (see §2.6)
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
(see the imports note above).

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

### 4.3 Escaping & safety (read this before writing LaTeX)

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

### 4.4 Template-bundled assets (`ctx.asset`, `ctx.templateDir`)

Components and the document shell can reference files that ship inside the
template directory:

- **`ctx.asset(ref)`**: resolves `ref` against the template dir, returns an
  **absolute** path (safe to use directly in `\includegraphics`), and
  auto-converts `.svg` refs to PDF. Requires the `rsvg-convert` binary for SVG
  (the same tool the diagram pipeline uses); a missing binary is a hard error
  (`brew install librsvg` on macOS). Resolution is against the **defining**
  template's dir, i.e. the template that declares the component, which may be
  a parent in the `extends` chain, not necessarily the leaf template being
  rendered. For a component in a project's `components/` it is the project
  folder. SVG→PDF conversions are memoized per render (same source path never
  reconverted twice).
  `ctx.asset` also takes a folder (`ctx.asset("fonts")`) and returns its
  absolute path, with everything below it readable to LaTeX.
- **`ctx.templateDir`**: the raw absolute template root. Use it for what the
  component's own code reads, such as listing a folder of the template before
  choosing a ref for `ctx.asset`. Do not hand LaTeX a path built from it: see below.

**What LaTeX can read in Docker.** In the Docker image Tectonic runs under
Landlock and can read only the document's images, the files and folders
`ctx.asset` returned during the render, and the system's fonts and TeX packages.
A path built from `ctx.templateDir` works locally and fails in Docker. A file
`ctx.asset` returned does not make its neighbours readable: if a `.sty` or
`.tex` file loads other files of the template, pass their folder to `ctx.asset`.

```ts
// Fonts: the folder, so fontspec finds every face in it.
const fonts = ctx.asset("fonts");
raw(`\\setmainfont{Brand}[Path=${fonts}/, UprightFont=*-Regular, BoldFont=*-Bold]`);

// A bundled .sty, and the files it or the shell \input: their folder.
const tex = ctx.asset("tex");
raw(`\\usepackage{${tex}/brand}`);  // tex/brand.sty
raw(`\\input{${tex}/titlepage}`);   // tex/titlepage.tex
```

Logo in the running header (in the `document` shell):

```ts
return raw(`\\includegraphics[height=8mm]{${ctx.asset("logo.svg")}}`);
```

`ctx.asset` throws if the referenced file doesn't exist under the template dir
(`Template asset not found: '<ref>' (looked in <templateDir>)`) and rejects path
traversal the same way `resolveAssetPath` does for document-relative assets.

### 4.5 Component preambles

Each component may export a `preamble` (LaTeX) injected **once** before `\begin{document}`. Identical preambles across components are **deduplicated** (set-based, trimmed). Put `\usepackage{...}` and environment/macro definitions here. (`minted` is forbidden; tectonic runs without shell-escape.)

### 4.6 Register the component

**Auto-discovery (recommended):** any file dropped in a template's `components/` directory is registered automatically; no `template.yaml` edit needed:

- **TS component** (`*.ts`): registered under the filename stem (e.g. `banner.ts` → `banner`). Keep `meta.name` the same as the stem.
- **YAML component** (`*.component.yaml`): registered under its `name:` field.
- **`block:*` components** are never auto-discovered; they must be registered explicitly.

Explicit `template.yaml` entries always win over auto-discovered files (useful for `defaults:` and partial `extends:` overrides). A file that the template's `overrides:` names is not registered as a component of its own.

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

### 4.7 Permissions: what component code may do

Each owner of non-bundled code gets one Node process for the whole command, started with Node's permission model: the project (its `components/` and `templates/*/components/`) and each kit you add. The process can always read its owner's own folder. Everything else must be declared.

A project declares it in `druckform.yaml`:

```yaml
permissions:
  network: true          # any host
  readProject: true      # read files below the project folder
  writeProject: true     # write files below the project folder
  programs: true         # start other programs: the code can do anything the user can
  env: [EXCHANGE_API_KEY] # only these environment variables are passed
```

A kit declares the same keys in its `package.json`:

```json
{ "druckform": { "permissions": { "network": true, "env": ["EXCHANGE_API_KEY"] } } }
```

- A missing key, `false` and an empty `env` mean "not granted". An unknown key, a flag that is not `true`/`false`, or an `env` that is not a list of names is an error naming the file and the key.
- The project folder is the folder of the `druckform.yaml` that applies to the document; outside a project it is the document's folder.
- `programs` also passes `PATH`, so programs can be started by name.
- Workers, native addons and WASI are blocked in every case.
- The permissions of a project, and of each installed kit, need the user's approval before `render` or `preview-component` use them: `druck approve`, see the [README](../README.md#permissions-for-code-components). `lint`, `doctor`, `components` and `templates` run the code with no permissions. A component that needs one may then fail in `doctor`'s test render; `doctor` notes each project or kit whose permissions are not approved yet; the note does not make `doctor` fail, since CI and agents cannot approve.

When the code uses something it was not granted, the component fails with Node's error and a hint that names the missing permission and the file to declare it in.

**`ctx.permissions`** tells the component what its process was started with, so it can print a placeholder instead of failing:

```ts
export const render: Component<typeof schema> = (params, _children, ctx) => {
  if (!ctx.permissions.readProject) return Tex`(${params.file} needs readProject)`;
  return Tex`${fs.readFileSync(params.file, "utf8")}`;
};
```

It is all `false` and `env: []` under `lint`, `doctor` and the other commands without permissions. Bundled components get every flag `true` and `env: []`.

**Node versions.** Kits with code need Node 26. On Node 22.13 and 24, project code also runs restricted, but those versions cannot block the network: the code can use it without declaring it, while `ctx.permissions.network` stays `false` unless declared and approved. The Docker image uses Node 26.

**Limits.** A call that takes longer than 30 s stops the process ("did not finish within 30 s"); the heap is capped at 512 MB. A stopped process is not started again within the same command; in `preview-component --watch` the next change starts a new one. The README lists [what the process does not protect against](../README.md#permissions-for-code-components).

**What breaks for existing projects:**

- Components that read files, use the network or read environment variables stop working until `druckform.yaml` declares the permission and the user approves it.
- Components that import packages from outside the project folder (for example a `node_modules` above it) fail; the error names the package.
- Bundled components are unchanged.

## 5. Creating & overriding templates

### 5.1 `template.yaml` structure

```yaml
name: <string>                 # required — the template id used everywhere
description: <string>          # optional
extends: <templateName>        # required — `base` or a template that extends it
style:                         # optional — inline default style, merged down the chain (see §3.5)
  tokens: { colors: { accent: "#2E5AAC" } }
components:
  <componentName>:
    source: <path>             # full definition (new or full override)
    # OR
    extends: <parent>.<comp>   # partial override: keep parent source, only change defaults
    defaults:
      <param>: <value>         # default param values merged down the chain
overrides:                     # optional — redraw components of kits (see §5.8)
  <kitName>:
    <componentName>: { source: <path> }
```

Three rules hold for every template:

- It extends `base`, directly or through another template. A template without `extends` is an error. `druck new template` writes `extends: base` unless you pass `--extends`.
- It keeps every component of `base`. It can redraw them, but `<name>: null` on one is an error.
- It cannot be named `base`.

So a document that uses only `base` components works with every template.

### 5.2 Discovery: bundled vs user templates

- **Bundled**: shipped under the package's `templates/` dir (`base`; `report` and `examples`, which extend it).
- **User**: every immediate subdirectory with a `template.yaml` in the project's `templates/`.
- **Kit**: the templates inside the installed kits (see [§5.7](#templates-in-a-kit)).

For equal names the project wins over the bundled templates.

To add your own templates, make the folder of your documents a [project](authoring.md#projects):

```bash
cd offers                         # the folder with druckform.yaml
druck new template --name acme    # writes templates/acme/template.yaml
druck templates                   # now lists acme
```

Templates that documents outside a project need as well belong in a kit: create one with `druck kit new <name>`, move the templates into its `templates/` folder, then add it for yourself with `druck kit add -g file:<kit folder>` ([Publishing a kit](#publishing-a-kit)).

#### Auto-discovery of components

Within any template directory, druckform scans the `components/` subdirectory and auto-registers files it finds there:

- `*.ts` → registered under the filename stem (keep `meta.name` the same).
- `*.component.yaml` → registered under the `name:` field declared inside.
- `block:*` names are **never** auto-registered; they require explicit `template.yaml` entries.

Explicit `template.yaml` component entries always take precedence over auto-discovered files, so you can still override `defaults:`, use partial `extends:`, or remove (`null`) an auto-discovered component of a parent template other than `base`.

> **Imports:** TS components of a project or a kit need no local `node_modules` for `zod` and `@druckform/core`; they come from the installed `@druckform/core`. See [§4.2](#42-typescript-component-ts) for other imports.

### 5.3 The `extends` chain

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

The target must be declared **earlier in the same file** (or inherited from a parent template) — `callout` above `warning`, not below it. A target that resolves to nothing (a typo, or a component that a parent template removed with `<name>: null`) is a load-time error, not a silent no-op.

**An alias follows its target to the end of the chain.** Aliases are resolved after every template in the chain is merged, so a child template that overrides `callout` (with `source:` or a file in its `components/` directory) gets its own callout behind `note`, `tip`, `warning`, `danger` and `infobox` too, with each alias's `variant` default kept. There is no need to re-declare the aliases. Defaults merge target → alias; re-declaring an alias in a child merges its new defaults over the inherited alias's. A child that gives an alias its own `source:` replaces it outright. Removing the target of an alias with `<name>: null` (possible only outside `base`) removes only that name: the alias keeps the implementation it had at that point. A same-name entry (`infobox: extends base.infobox`) refines whatever `infobox` currently is, so `report`'s `infobox` keeps following `callout` as well.

### 5.4 Ways to override

| Goal | Mechanism | Example |
|------|-----------|---------|
| Change only default params of an inherited component | `extends: parent.comp` + `defaults:` | `report`'s `infobox` |
| Replace a component's implementation | `source:` (new file, same name) | `fancy`'s `block:table` |
| Remove a component of a parent template other than `base` | `<name>: null` | `banner: null` |
| Redraw a component of a kit | `overrides:` | see [§5.8](#58-overriding-a-kits-components) |

Components of `base` that the child does not mention are inherited 1:1. They can't be removed, so a document keeps working when it changes the template. Redraw a component that doesn't fit instead. A file with its name in `components/` is enough:

```yaml
# components/infobox.component.yaml
name: infobox
description: "Info box as an indented block with a coloured title."
params:
  title:  { type: string, required: true }
  accent: { type: color,  required: false, default: accent }
slots:
  children: true
emits: |
  \begin{quote}
  \textcolor{{{accent}}}{\textbf{{{title}}}}\par
  {{children}}
  \end{quote}
```

An override must accept everything the original accepts, or documents break with this template. `druck doctor` checks that (see [§5.6](#56-validate-a-template-with-druck-doctor)). Here `accent` has to stay. `variant` may go, because the alias `infobox` sets it itself.

A component that only a parent template adds can be removed:

```yaml
# template.yaml — the parent `acme` (§7) has a banner, this template doesn't
name: acme-plain
extends: acme
components:
  banner: null
```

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

### 5.5 Overriding the document shell (page layout)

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

`geometry` is loaded **bare** (no options) as part of the engine core; page size and margins are applied afterwards via `\geometry{…}`, compiled from the style's `page` tokens (see [§3.1](#31-anatomy)/[§3.2](#32-what-each-token-compiles-to)). A shell wanting different page setup than the style tokens provide should call `\geometry{...}` itself — never `\usepackage[...]{geometry}` again, which raises LaTeX's "Option clash for package geometry" because the package is already loaded. `druck doctor` flags this (see [§9 Common errors](#common-errors)).

#### Landscape hook

The engine core loads `hyperref` with `\hypersetup{hidelinks}`: links work but print no coloured box. A shell that wants visible links calls `\hypersetup{colorlinks,linkcolor=…,urlcolor=…}` itself.

The engine core loads `placeins` and defines `\druckSectionBarrier` as `\ifinner\else\FloatBarrier\fi`. The composer emits it before every level-1 heading, independent of `block:heading`, so figures stay within their section; inside a box it does nothing. A template that wants figures to float freely redefines it: `\renewcommand{\druckSectionBarrier}{}`.

The engine core defines `\druckLandscapeHook` as empty. It runs right after `\begin{landscape}` of every `:::landscape` block. A template or document shell can redefine it, for example to drop the header and footer on landscape pages:

```latex
\renewcommand{\druckLandscapeHook}{\thispagestyle{empty}}
```

#### Page breaking of tables

Base tables use `xltabular` and break across pages. A template that overrides `block:table` decides page breaking for itself: nothing in the engine forces a table to break or to stay together.

### 5.6 Validate a template with `druck doctor`

Before rendering, run `druck doctor -t <name>` to validate all components and config in a template without needing a document or style file:

```bash
druck doctor --template acme
druck doctor --template acme --json   # machine-readable LintContract
```

`doctor` resolves the full `extends` chain and checks, among other things:

- **Template rules**: the template extends `base`, removes none of its components, and every component file loads.
- **Declarative slots**: every `{{slot}}` in a declarative component's `emits` refers to a declared param, `children`, `label` or `fm.*`.
- **Undeclared tokens**: a TS component that calls `ctx.token("x")` or `ctx.color("x")` without declaring the token (`tokenRef` or `meta.requiredTokens`).
- **Unescaped param interpolation**: TS components that splice `params.*` strings directly into LaTeX without `escapeTeX` or `Tex`.
- **Document-shell body marker**: a `document` override that doesn't emit `DRUCKFORM_BODY` in its output (caught without running tectonic).
- **Overrides**: a component that replaces one of `base`, of a parent template or of a kit still works for documents written for the original.

In a project, `doctor` also checks the project's components and uses its style.

Any finding, also a warning, makes `doctor` exit non-zero. Use it as a lightweight authoring gate in CI or before handing a template off to others.

#### What the override check finds

`doctor` reports an override that

- has another form (`leaf` instead of `container`),
- does not accept content although the original does,
- lacks a param, or an allowed value of a param,
- accepts fewer values, for example only numbers,
- requires a param that was optional or didn't exist, unless the registration gives it a default.

It reports only what it can prove. It does not notice

- two different patterns (`regex`) for one param, or a check written as code (`refine`), when none of its sample texts shows the difference,
- params of a schema whose object is wrapped in something that can change them, such as `z.preprocess(…)`,
- what the LaTeX does: an override of `finding` that forgets `{{label}}` or the entry for `::findings-summary` passes, but `:ref` then prints `??`,
- overrides of a kit that isn't available. `doctor` warns about those.

So render a document with every redrawn component as well.

#### Kits in `doctor`

`doctor` activates the available kits that the template names in `overrides` or in an alias (`extends: <kit>.<component>`), so both are always checked. `--use` adds a second check with exactly the given kits, for example to find out whether your template and a kit fit together:

```bash
druck doctor --template acme --use consulting
```

### 5.7 Kits

A kit adds components to any template. The document chooses it:

```yaml
---
template: report
use: [consulting]
---
```

druckform ships no kit. `druck kit list` shows the kits installed with `druck kit add` for the project, or for you with `-g` ([README](../README.md#installing-kits)). The examples here use `@druckform/consulting-kit` (short: `consulting`), installed with `druck kit add @druckform/consulting-kit`. Every kit uses the format below; [Publishing a kit](#publishing-a-kit) says what an installable kit needs on top. How documents use kits, including prefixes, is in the [authoring guide](authoring.md#kits).

The order is `base`, then the kits in the order of `use:`, then the components of the [project](authoring.md#components-of-a-project), then the rest of the template chain. So the template has the last word on looks.

| Situation | Result |
|---|---|
| Two kits have the same component name or reference type | Error; give one of them a prefix |
| The template has its own component with the name of an active kit component | Error; use `overrides` ([§5.8](#58-overriding-a-kits-components)) or rename it |
| Two kits give one token different defaults | Warning; the first kit in `use:` wins |
| The style of the template or the project, or `--style`, sets a kit's token | That value wins |
| The kit isn't available | Error that names the available kits |

Only the `use:` of the main document counts. A template can't activate a kit, and an included file can't either.

#### The kit format

```
legal/
  package.json            name (required), version, description, druckform.versions (required)
  kit.yaml                optional
  components/             auto-discovered, as in a template
  templates/<name>/       optional, each with a template.yaml
```

`package.json` gives the kit its name, and under `druckform.permissions` what its code may do ([§4.7](#47-permissions-what-component-code-may-do)):

```json
{
  "name": "@acme/legal-kit",
  "version": "1.0.0",
  "description": "Numbered clauses for contracts.",
  "druckform": { "versions": ["0.7"] }
}
```

Only official kits have a short name: `x` stands for `@druckform/x-kit`.

`kit.yaml` describes the components. It takes `tokens`, `frontmatter` and `components`, nothing else:

```yaml
tokens:
  colors: { clauseRule: "#5A6B7B" }     # colors and spacing only
frontmatter:                            # as in template.yaml
  jurisdiction: { default: "n.a." }
components:                             # as in template.yaml
  penalty:                              # alias of the kit's own component
    extends: clause
    defaults: { title: Penalty }
    description: "Clause with the title Penalty."
  hint:                                 # alias of a base component
    extends: base.callout
    defaults: { variant: tip }
```

`components/clause.component.yaml`:

```yaml
name: clause
description: "A clause with an id and a title."
ref: clause
params:
  id:    { type: string, required: true }
  title: { type: string, required: true }
  rule:  { type: color,  required: false, default: clauseRule }
slots:
  children: true
preamble: |
  \newcounter{acmelegalclause}
emits: |
  \par\medskip\refstepcounter{acmelegalclause}\label{{{label}}}%
  \noindent\textcolor{{{rule}}}{\rule{1em}{0.6em}}\enspace
  \textbf{\theacmelegalclause\enspace {{title}}}\par
  {{children}}
example: |
  :::clause{id="liability" title="Liability"}
  Each party is liable for damage it causes.
  :::
```

#### Rules for kits

The design belongs to the template. A kit only adds components. These are errors:

- A component named `document`, `block:*`, like a reserved directive (`include`, `raw`, …) or like a component of `base`.
- A token or frontmatter field that `base` already has.
- `fonts`, `page` or other style settings in `kit.yaml`.
- `extends` to anything but the kit's own components and those of `base`.
- The reference types `fig`, `tab` and `section`.

Two rules druckform can't check:

- **A kit must not change the page through raw LaTeX.** A preamble runs in every document that uses the kit, even if no component of it appears. Don't touch margins, fonts, headers or the commands of other packages there. `\usepackage` for what the components need is fine.
- **Prefix your LaTeX macros, environments and counters** with the kit's name, e.g. `\acmelegalclause`. Two kits that both define `\clausetitle` can't be used together, and a prefix in `use:` doesn't help: it renames components and reference types, not LaTeX names.

Use `ctx.label` / `{{label}}` for labels and never write the type into the LaTeX yourself, or the component breaks under a prefix.

#### Templates in a kit

A kit can bring templates. They follow the rules of [§5.1](#51-templateyaml-structure). A document names them by the kit:

- `template: "@acme/legal-kit"`: the kit's only template, or the one in `templates/default/`.
- `template: "@acme/legal-kit/letter"`: the one in `templates/letter/`, when there are several.

Neither activates the kit's components. For those the document still needs `use:`.

#### A kit component under another name

A template can add an alias of a kit's component. Name the kit, so that the alias works whatever prefix the document chooses:

```yaml
components:
  blocker:
    extends: "@druckform/consulting-kit.finding"    # or consulting.finding
    defaults: { severity: critical }
```

Such a template works only in documents that use the kit; without it the alias is an error. `druck doctor` activates the kit itself, so it checks the alias but doesn't tell you that a document needs `use:`.

#### Publishing a kit

A kit is installed from npm, from a git repository, from a packed `.tgz` file or from a folder (see the [README](../README.md#installing-kits)). Whatever the source, `druck kit add` and `druck kit install` check the kit before they list it. They read its files and bundle its code components, but never run any of its code, and no install script runs.

**`package.json`** needs:

```json
{
  "name": "@acme/legal-kit",
  "version": "1.2.0",
  "druckform": {
    "versions": ["0.7", "0.8"],
    "permissions": { "network": true }
  }
}
```

- `name`: the name projects list the kit under in `kits:`. It must match, or `add` and `install` fail naming both names.
- `version`: a semver version. npm kits are pinned by it; for git kits the commit counts.
- `druckform.versions`: the druckform versions the kit supports, as `<major>.<minor>`. A kit without it can't be added. Below druckform 1.0, a druckform version that is not listed is an error. From 1.0, a missing minor is a warning and a missing major is an error. Add a version once you have tested the kit with it.
- `druckform.latex`: the LaTeX packages the kit's components load, a list of names (`^[A-Za-z0-9][A-Za-z0-9-]*$`). Optional. See below.
- `druckform.permissions`: what the kit's code components may do ([§4.7](#47-permissions-what-component-code-may-do)). Leave it out when they need nothing. Each user approves the list once per kit and origin; a new version that asks for more asks again, one that asks for the same or less doesn't.

**Libraries.** A code component may import npm packages, but only ones that lie inside the kit, in its own `node_modules`. A package found anywhere else fails at `add` with: ``Kit '<name>': <component file> imports '<package>', which is not in the kit. Add it to "dependencies" and "bundleDependencies" in the kit's package.json, then pack or publish the kit again.``

- npm and `.tgz` kits: list each library under `dependencies` **and** `bundleDependencies`, run `npm install`, then `npm pack` or `npm publish`. npm then puts the libraries into the archive:

  ```json
  {
    "dependencies": { "chart-lib": "^3.1.0" },
    "bundleDependencies": ["chart-lib"]
  }
  ```

- git kits: druckform takes the files of the commit and runs no install, so commit `node_modules` with the libraries the components need, or bundle each component with its libraries into the component's own file before you commit (for example with esbuild).

**LaTeX packages.** List each package a component loads with `\usepackage` in `druckform.latex`, for example `"latex": ["lipsum"]`. `druck kit add`, `install` and `update` prepare a local Docker image `druckform-latex:<hash>` with those packages (and warm the local Tectonic cache), so renders in Docker do not download them. `druck kit check` reports a component that loads a package the kit does not list: `Component '<x>' loads LaTeX package '<p>', which the kit does not list in druckform.latex.`

**Author workflow.**

1. `druck kit new @acme/legal-kit` creates the folder: `package.json` (with `"permissions": {}`), `kit.yaml`, a template, a component, `example.md` and a README. A kit with one template addresses it by the kit's name. `--dir` picks the folder, `--skill` puts the kit in `kit/` and adds `skill/SKILL.md`, `--plugin [--standalone]` makes a Claude Code plugin around it ([Company plugins](#company-plugins)), `--json` prints the result.
2. `druck kit check [folder]` runs the same checks as `kit add` and renders `example.md` in a throwaway home that approves exactly the permissions the kit declares. It exits 1 on errors; `--json` gives a machine-readable report.
3. `druck kit pack [folder] [--out <file>]` copies the files in the `files` list of `package.json` and the production dependencies into the kit, writes `bundleDependencies`, checks the kit again and writes the `.tgz`. Publish that file with `npm publish <file>.tgz`, or hand it out. `pack` needs a `files` list (`kit new` writes one) and does not read `.npmignore` or `.gitignore`, so negated entries such as `!secret.ts` are refused. Dependencies that are linked from outside the kit, such as npm `file:` links or pnpm workspaces, are refused: `Dependency '<name>' is linked from outside the kit (<target>). druck kit pack cannot bundle linked or workspace dependencies; install it as a regular dependency.`

**Shipping a kit with a skill.** `druck kit pack --skill <dir>` writes `<dir>/kit.tgz`. The skill's `SKILL.md` tells the agent to run `druck kit add -g file:<skill folder>/kit.tgz` before it renders, which installs the kit into the user's own list and updates it when the skill carries a newer one. In a project that does not list the kit, the agent also runs `druck kit add user:<name>`. The user approves the kit's permissions as for any other kit. A packed kit that is older than the installed one replaces it and prints `Replaced '<name>' 1.3.0 with 1.2.0.`

**Kept `.tgz` copies.** druckform stores every `.tgz` kit it adds or installs as `~/.druckform/tarballs/<sha512 hex>.tgz`, read-only; the kit list keeps the path as written (`file:./vendor/kit.tgz` in a project, the absolute path user-wide). `add` and `install` use that copy when it matches the lockfile's checksum, so a `.tgz` that was moved or deleted no longer breaks a re-install. `kit add file:<x>.tgz` compares the file's checksum first: when the list already has a kit of that name with that checksum, it does nothing, whatever the path, and asks for no approval (`'<name>' <version> is already installed.`). A changed file replaces the kit; from a new path it asks for approval again, because the path is part of the kit's origin. `druck kit prune` removes copies that no lockfile names.

**Links.** A symlink inside the kit must point to a file or folder inside the kit; one that leads outside is an error at `add` and, for folder kits, at every render. npm, pnpm and git put such inner links into `node_modules`, which is fine. `node_modules/.bin` is skipped.

**Node.** Kits with code components need Node 26. `add` warns on older Node, a render fails; both end with `Upgrade to Node 26, or render with --engine docker.`

#### Company plugins

A company plugin hands a company's kit, and its writing rules, to people who use Claude, without npm or git logins. They install the plugin; its skill tells Claude to install the kit from the plugin before rendering.

```bash
druck kit new @acme/acme-kit --plugin --dir acme-plugin
```

```
acme-plugin/
├── .claude-plugin/
│   ├── plugin.json          # name acme (the kit's short name), the kit's version, a dependency on the druckform plugin
│   └── marketplace.json     # a one-plugin marketplace, so the repository can be added as one
├── skills/acme/SKILL.md     # the company skill: how to install and use the kit, company rules
└── kit/                     # the kit source, as druck kit new creates it
```

- `plugin.json` depends on the `druckform` plugin of the `druckform` marketplace. `marketplace.json` allows that dependency (`allowCrossMarketplaceDependenciesOn: ["druckform"]`) and its description tells users to add the `druckform/druckform` marketplace too.
- The company skill tells Claude to run `druck kit add -g file:${CLAUDE_PLUGIN_ROOT}/kit.tgz` before the first render of a session (inside a project that doesn't list the kit also `druck kit add user:<name>`), to use the kit's templates and components, and never to approve on the user's behalf: if druckform asks for approval, the user runs `druck approve` in a terminal. Write the company's writing and layout rules into its "Company rules" section.
- `druck kit pack --plugin acme-plugin` checks and packs `acme-plugin/kit/` to `acme-plugin/kit.tgz` and sets `version` in `plugin.json` and in the marketplace entry to the kit's version. Claude Code delivers new plugin files only when that version changes, so raise the version in `kit/package.json` for every change you ship, also for a change to the company skill alone. Commit `kit.tgz` with the rest and push the folder as a git repository.
- Users add both marketplaces and install the plugin:

  ```
  /plugin marketplace add druckform/druckform
  /plugin marketplace add <your-org>/<your-repo>
  /plugin install acme@acme
  ```

- Claude Code puts every plugin version into a folder of its own. An unchanged `kit.tgz` in a new folder is recognised by its content ([kept copies](#publishing-a-kit)): nothing is installed again and no approval is asked. A changed `kit.tgz` is installed from the new folder, which is a new origin: a kit whose code asks for permissions asks each user to approve again. A kit that asks for none needs no approval.
- Plugin dependencies work in Claude Code: the terminal, the desktop app's Code tab and VS Code. For other surfaces, `--standalone` leaves the dependency out and copies druckform's own `druckform` skill into `skills/druckform/`. `druck kit pack --plugin` replaces that copy with the skill of the druckform that runs it, so it follows druckform releases. Don't edit the copy; company rules belong in the company skill. Cowork is untested; claude.ai chat can't render (it blocks the hosts Tectonic loads LaTeX packages from).
- `druck kit new --skill` and `druck kit pack --skill` stay for a plain skill folder without a plugin.

### 5.8 Overriding a kit's components

A template redraws a kit's component under `overrides`:

```yaml
name: house
description: "House style."
extends: base
overrides:
  "@druckform/consulting-kit":                                # or consulting
    finding: { source: components/finding.component.yaml }    # redraw it
    exec-summary: { defaults: { title: Summary } }            # change only defaults
```

`components/finding.component.yaml`:

```yaml
name: finding
description: "A finding in the house style."
params:
  severity: { type: string, required: true }
  id:       { type: string, required: true }
  title:    { type: string, required: true }
slots:
  children: true
preamble: |
  \makeatletter
  \newcommand{\housefindinglabel}[1]{\def\@currentlabel{#1}}
  \makeatother
emits: |
  \par\medskip\noindent\textbf{{{id}} ({{severity}}): {{title}}}\par
  \begingroup\housefindinglabel{{{id}}}\label{{{label}}}\endgroup
  \addcontentsline{fnd}{finding}{\protect\findingentry{{{id}}}{{{severity}}}{{{title}}}}
  {{children}}
example: |
  :::finding{severity="high" id="F-01" title="Leaked key"}
  The key is in the log.
  :::
```

- An entry takes `source`, `defaults`, `description` and `example`. `null` and `extends` are errors: a kit's component can't be removed.
- Write the kit's own component names, without a prefix. The override works with any prefix.
- It has no effect while the kit isn't active, so one template can carry overrides for several kits.
- The component keeps the kit's reference type. `ref:` isn't needed for `{{label}}`.
- Write the label with `{{label}}` or `ctx.label(id)`, also in a file that you move here from `components/`. A fixed `\label{finding:…}` breaks `:ref` when the document gives the kit a prefix.
- In a chain of templates, a later `source` replaces the kit's component again; a later entry without `source` refines the parent's override.
- A plain entry under `components:`, or a file in `components/` that `overrides` doesn't name, is an error while the kit is active.

---

## 6. Built-in block elements (GFM)

GFM block-level Markdown is rendered by built-in components in the **`base`** template under the reserved **`block:`** namespace. Because they're ordinary components, **any template can override them** through the `extends` chain (as in [§5.4](#54-ways-to-override)).

| Component | Renders | Default preamble |
|-----------|---------|------------------|
| `block:heading` | `#`…`######` → `\section`…`\subparagraph` | none |
| `block:list` | bullet / ordered / **task** lists | `amssymb` |
| `block:table` | GFM tables w/ alignment, caption, widths, `.compact`/`.numeric` → `tabularx` + `booktabs` | `tabularx`, `booktabs`, `array`, `capt-of` |
| `block:blockquote` | `>` → `quote` | none |
| `block:codeblock` | fenced code and `::code` → highlighted `Verbatim` | `fvextra` |
| `block:image` | `![alt](src)` → `\includegraphics` | `adjustbox` |
| `block:hr` | `---` → `\rule` | none |

`block:image` resolves each Markdown image `src` against the document's **assets
root** (the `--assets <dir>` CLI flag, default: the document's folder; see the [CLI reference](#cli-reference))
to an absolute path via `resolveAssetPath`
before emitting `\includegraphics`. It also caps the image height at
`\druckImageMaxHeight` (default `0.82\textheight`, overridable per-document or
per-image via `maxheight=<n>` in the image title; see [§2.4](#24-diagrams)).

### 6.1 The `element` payload

Block components receive the 4th `render` arg, a typed `BlockElement`:

```ts
type BlockElement =
  | { kind: "table"; alignments: Array<"left"|"center"|"right"|null>;
      header: string[]; rows: string[][];           // cells = pre-rendered inline LaTeX
      attrs: { caption?: string;                    // pre-rendered inline LaTeX
               id?: string;                         // raw; label as tab:<sanitizeLabelId(id)>
               widths?: number[];                   // only when valid
               classes: string[] } }                // always present
  | { kind: "codeblock";
      language: string | null;                      // as written (first word of the fence)
      code: string;                                 // the text as written
      highlighted?: string;                         // fvextra body: escaped and coloured
      lang?: string;                                // resolved highlight.js language
      attrs: { highlight: number[];                 // printed line numbers to mark
               numbers: boolean; firstLine: number } }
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

### 6.2 Reserved namespace rules

- User templates **may override** the seven known `block:*` names.
- User templates **may not invent** new `block:*` names; loading throws:
  `… uses the reserved 'block:' namespace for unknown component 'block:foo'`.
- Need a new block-ish component? Give it an ordinary name (no `block:` prefix) and use it via a `:::` fence.

---


### 6.3 Chart data (`chart`)

`chart` is a normal `base` component, but the engine hands it its data as the 4th `render` argument, a `ChartData` (exported from `@druckform/core`). The same goes for every alias whose `extends` chain reaches `chart`, and for a child template's own `chart`, which must be a TypeScript component with `meta.chartData: true` (a declarative `chart` is an error).

```ts
interface ChartData {
  kind: "chart-data";
  columns: string[];          // header cells as written
  rows: string[][];           // data cells as written
  headerLatex: string[];      // typeset: inline Markdown for a table, escaped text for CSV
  cellLatex: string[][];
  numberFormat: "comma" | "point";  // how numbers are printed (the document's)
  dataFormat: "comma" | "point";    // how the cells are written (chart attribute, else document)
  lang?: string;
  tableLatex: string;         // the data as block:table output (for show-data)
  cols: { x: number; y: number[]; label?: number; id?: number; likelihood?: number; impact?: number };
}
```

The engine has already validated the data when `render` runs: every value cell `cols` names parses with `parseChartNumber(cell, dataFormat)`. A custom `chart` can draw everything itself, or reuse `renderChart(params, data, ctx)` and `CHART_PREAMBLE` (pgfplots, the polar library and the fallback colours). Validation reads base's attribute names, so an override keeps them and may add its own. The payload came with component contract version `2`; the current version is `3` (see [§3.3](#33-how-components-reference-tokens)).

### 6.4 Code (`block:codeblock`, `code`, inline)

The engine highlights code (highlight.js scopes, mapped onto colour groups) and hands `block:codeblock` the result; the highlighter is not part of the SDK. `::code{src=…}` produces the same `codeblock` element from a file, so one override covers fences and files.

- `highlighted` is the body for `\begin{Verbatim}[commandchars=\\\{\}]`: tokens as `\druckCode{<Group>}{…}` and `\`, `{`, `}` as `\druckCodeBS{}`, `\druckCodeLB{}`, `\druckCodeRB{}`. Groups: `Keyword`, `String`, `Comment`, `Number`, `Function`, `Type`, `Meta`, `Variable`, `Added`, `Removed`.
- **The engine defines the code macros, whatever the template overrides:** the colours `druckCode<Group>` and `druckCodeHighlight`, `\druckCode`, `\druckCodeStyle<Group>`, `\druckCodeBS`/`LB`/`RB`, `\druckCodeWrap` and `\druckInlineCode`. They come after the style (a style token `codeKeyword` etc. sets the colour; the engine only fills in what is missing) and before the component preambles, so a preamble can `\renewcommand` them, e.g. `\druckCodeStyle<Group>` to change more than the colour (the base makes comments italic). An override can therefore typeset `highlighted` in its own `Verbatim` with `commandchars=\\\{\}`. `\druckCodeWrap{…}` wraps each token's text and does nothing by default; base `block:codeblock` lets it (`formatcom=\let\druckCodeWrap\druckCodeBreakWrap`) to `\FancyVerbBreakStart…\FancyVerbBreakStop`, so long strings and comments wrap. Base `block:codeblock` itself adds only `fvextra`, that wrapper and the bold line numbers.
- `attrs.highlight` holds printed line numbers. With `firstLine` 10, `highlight` `[12]` is the third printed line: pass both on as `firstnumber=10,highlightlines={12}`.
- An override that reads only `code` and `language` still works, and inline code and `::code` still compile under it; its blocks print without colours.
- Inline code in running text is `\druckInlineCode{…}` (default `\texttt`), coloured with the same macros when it has a `{.lang}`. Headings, captions and header cells keep a plain `\texttt`.
- `code` is a `base` component with `meta.codeData: true`: the engine reads the file and renders it through `block:codeblock`; its own `render` is not called. A child template's own `code` without `meta.codeData` is an ordinary component.

## 7. Worked example: a custom template end-to-end

Start with a [project](authoring.md#projects), the folder for your documents and your template:

```bash
mkdir offers && cd offers
echo "template: acme" > druckform.yaml
druck new template --name acme
```

The last command writes `templates/acme/template.yaml`. Replace its content:

```yaml
name: acme
description: "ACME house style."
extends: base
style:                      # inline house style, merged over base (see §3.5)
  tokens:
    colors: { accent: "#00AA77" }
components:
  "block:table":            # override GFM tables with a branded look
    source: components/block-table.ts
  banner:                   # add a new component used via ::: banner
    source: components/banner.component.yaml
```

For `templates/acme/components/block-table.ts`, copy the code of [`fancy-table`](examples-gallery.md#fancy-table-blocktable-structured-element-override).

`templates/acme/components/banner.component.yaml`:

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

`doc.md`:

```markdown
:::banner{title="Offer"}
:::

| Item     | Days |
|----------|------|
| Workshop | 2    |
```

Check the template, then lint and render. No `-t` is needed, because `druckform.yaml` names the template, and no `--style`, because the template carries its own:

```bash
druck doctor -t acme
druck lint doc.md
druck render doc.md                              # writes doc.pdf
druck render doc.md --style client-brand.yaml    # optional override
```

(Remember: a `token`- or `color`-typed param like `bg: accent` makes `accent` a *required* token; the effective style must define `colors.accent`.)

---

## 8. Contracts & types

All `--json` outputs share `schemaVersion: "1"`.

```ts
interface Finding { severity: "error" | "warning"; component: string; message: string; line?: number; }

interface TemplatesContract  { schemaVersion: "1"; templates: Array<{ name; extends: string|null; origin: "bundled"|"user"|"kit"; description? }>; error? }
interface KitsContract       { schemaVersion: "1"; kits: Array<{ name; shortName?; description?; components: string[]; templates: string[]; source: string; version: string|null; cachedAt: string|null; permissions; approved: boolean }>; error? }
interface ComponentsContract { schemaVersion: "1"; template: string; components: Array<{ name; description; params; acceptsChildren; example?; source?: string; acceptsElement: boolean; form: "inline" | "leaf" | "container"; contractVersion: string; defaults; ref?: string; kit?: string }>; error? }
interface LintContract       { schemaVersion: "1"; ok: boolean; findings: Finding[]; project?: string }
interface RenderContract     { schemaVersion: "1"; status: "ok"|"error"; pdf: string|null; error?: { summary; findings: Finding[] }; log?: string; project?: string }
```

`error` (`{ summary; findings: Finding[] }`) is set when the templates or kits can't be loaded; the list is then empty. `project` is the path of the `druckform.yaml` that `lint` or `render` used. `log` is the path of the LaTeX log, written only when LaTeX fails. In `ComponentsContract`, `ref` is the component's reference type and `kit` the full name of the kit it comes from.

SDK surface importable from `@druckform/core` (for TS components):

```ts
// values
import { escapeTeX, Tex, raw, RawTeX, resolveAssetPath, z, tokenRef } from "@druckform/core";
// types
import type {
  Component, ComponentDef, ComponentMeta, RenderCtx, BlockElement, DocumentLayout,
  StyleConfig, StyleTokens, Finding,
  ResolvedTemplate, LintContract, RenderContract, TemplatesContract, ComponentsContract, KitsContract,
} from "@druckform/core";
```

(`FontSpec` is a type used inside `StyleTokens`/`StyleConfig` but is not itself
re-exported from `@druckform/core`; reference it structurally as `{ name: string; options?: string }` or via `NonNullable<StyleTokens["fonts"]["main"]>` (the bare `StyleTokens["fonts"]["main"]` includes `| undefined`).)

---

## 9. Reference

### Environment variables

| Var | Default | Purpose |
|-----|---------|---------|
| `DRUCK_ENGINE` | `auto` | execution engine for `render` and `preview-component`: `local`, `docker`, or `auto` (probes for tools; uses Docker if any are missing) |
| `DRUCK_DOCKER_IMAGE` | `ghcr.io/druckform/druckform:<version>` | Docker image override (where `<version>` is the installed @druckform/core package version) |
| `DRUCK_DOCKER_PLATFORM` | none | force the container platform when relaying to Docker (e.g. `linux/amd64`); passed as `docker run --platform` |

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
| `Unknown component 'foo'` | `::: foo` not in resolved template | check name / template / `extends`; if the message names a kit, add it to `use:` |
| `Unknown reference type 'foo'` | `:ref{kind=foo}`, but no component declares that type | use one of the listed types, or activate the kit that has it |
| `Template 'x' must extend 'base'` | `template.yaml` without `extends` | add `extends: base` |
| `cannot remove 'x': it is a component of 'base'` | `x: null` | remove the entry or redraw the component ([§5.4](#54-ways-to-override)) |
| `has its own entry for 'x', which is a component of the active kit` | the template defines a kit's component itself | move it to `overrides` ([§5.8](#58-overriding-a-kits-components)) or rename it |
| `reserved 'block:' namespace … unknown component` | user template defined a non-builtin `block:*` | rename without the `block:` prefix |
| `Component X extends unknown parent` | `extends: base.X` but parent has no `X`, or the target isn't declared earlier in the file | fix the `extends` target, reorder the entries, or add a `source` |
| LaTeX `Option clash for package geometry` | a `document` shell (or component) loads geometry with options, e.g. `\usepackage[a4paper,margin=2.5cm]{geometry}` — the engine core already loaded it bare | replace the package load with `\geometry{...}`; `druck doctor` reports this without needing to compile |
| LaTeX failure w/ source line | bad LaTeX from a component / missing package | add `\usepackage{...}` to the component `preamble` |
| garbled special chars in output | unescaped user string in a TS component | wrap in `escapeTeX(...)` or use `Tex` without `raw` |
```
