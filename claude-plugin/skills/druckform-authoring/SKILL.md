---
name: druckform-authoring
description: Use when creating or modifying a druckform component or template — adding a new component, writing a block override, authoring a document shell, or setting up a new template directory.
---

# Druckform Authoring

Author and validate custom components and templates for the druckform render pipeline. Two formats (TypeScript, declarative YAML), one loop.

Requires the `druck` CLI (`doctor`, `preview-component`). If it is missing or outdated, run the **druckform** skill's "Setup and updates" preflight (`npm install -g @druckform/core`) before starting.

## Where Components and Templates Live

Put them in a **project**, a folder with a `druckform.yaml` (an empty file is enough):

```
druckform.yaml                        # template: acme
templates/acme/template.yaml          # a template, with its own components/
components/signature.component.yaml   # for all documents of the project
```

- Run the commands below in the project's folder; they find `druckform.yaml` from the current folder upwards.
- A component in the project's `components/` works with every template and without `use:`. Use it for something the documents need whatever they look like. Put it into the template if it belongs to that design.
- A project component can't have the name of a component of `base`, of an active kit or of the document's template. To redraw one of `base` or of a kit, do it in a template.
- **Code in a project runs.** TypeScript and JavaScript components run when a document in the project is rendered, and also with `lint`, `doctor`, `components` and `preview-component`. Read the `.ts`, `.js` and `.mjs` files of a folder from someone else before the first of these commands.

Details are in https://github.com/druckform/druckform/blob/main/docs/design/projects.md. Templates live in a project or in a kit. For templates that documents outside a project need too, make a kit (see Kits below) and add it for the user with `druck kit add -g file:<kit folder>`.

## The Author Loop

```
scaffold → edit → doctor → preview → iterate
```

| Step | Command |
|------|---------|
| Scaffold | `druck new template --name <t>` (in a project), `druck new component --template <t> --name <n>` (without `--template`: into the project's `components/`; outside a project into `./templates/<t>/components/`, the layout of a kit folder) |
| Validate | `druck doctor --template <t>` |
| Preview | `druck preview-component -t <t> --name <n> --out /tmp/p.pdf` |
| Inspect | `druck components -t <t> --json` — returns `source`, `acceptsElement`, `form`, `contractVersion`, `ref` (reference type) and `kit` in addition to the consume fields |

`doctor`, `preview-component` and `components` take `--use <kits>` to activate kits (names separated by commas, no prefixes). `druck kit list` shows the available ones.

`druck doctor` validates the full template (all components, extends chain) without a document or style file (Distinct from `druck lint`, which validates a *document* against a template; see the `druckform` skill.) — run it before every preview. `preview-component` uses `meta.example` when `--params`/`--children` are omitted.

Add `--watch` to `preview-component` to re-render on every save while editing.

`preview-component` previews any registered `inline`, `leaf`, or
`container` component — it synthesizes the directive in the component's own `form`
(from `meta.form`), so the preview exercises the real render path. The `document`
shell, its parts (`form: part`) and `block:*` overrides are renderer-internal and cannot be previewed in
isolation — iterate on them with a full `render` against a small test document instead.

To iterate on a `block:table` override, render a one-table document:

```bash
cat > t.md <<'EOF'      # in the project's folder, so that the template is found
| Name | Role |
| --- | --- |
| Ada | Author |
EOF
druck render t.md -t <template>
```

For a `document` shell, give the test doc frontmatter (`title:` etc.) so the title block is exercised. `render` has no `--watch`, so re-run it after each edit. (Full `render` flags: see the `druckform` skill.)

Both `render` and `preview-component` accept `--engine local|docker|auto` (default `auto`) — if the local render tools (`tectonic`, `rsvg-convert`, `mmdc`, `java`) are missing, the command automatically relays into Docker. See https://github.com/druckform/druckform/blob/main/docs/reference/docker.md for details.

## Directive Components (inline / leaf / container)

Components are invoked via generic directives, one syntax with three forms by colon count:

| Form | Syntax | `meta.form` |
|---|---|---|
| inline | `:name[content]{attrs}` | `"inline"` — must emit inline LaTeX |
| leaf | `::name[content]{attrs}` | `"leaf"` — single line, no nested body |
| container | `:::name{attrs}` … `:::` | `"container"` (default) — can nest Markdown/components |

A container fence may have three or more colons; the closing line needs at least as many as its opener (`::::outer` … `:::inner` … `:::` … `::::`). An unclosed container is a render warning and a lint error.

**Attributes** `{#id .class key=val}`: `#id` (last wins if repeated), `.class` (repeats combine), `key="value"`/`key=value` (bare value has no whitespace), bare `key` alone → `"true"`.

**Inline firing rule:** a `:` only starts an inline directive when followed by a letter-initial name and immediately by `[content]` and/or `{attrs}` (at least one required) — this is what keeps `10:30`/`localhost:8080` as plain text. Escape a would-be directive colon with `\:` (standard Markdown backslash-escaping — `:` is an escapable punctuation character, so the leading `:` never reaches the directive rule). An unregistered name in any form is an error, not a passthrough.

**`raw` escape hatch** — reserved name, all three forms, emits its body verbatim (unescaped): `:::raw{format=latex} ... :::`, `::raw[...]{format=latex}`, `:raw[...]{format=latex}`. Only `format=latex` is honored (emitted as-is); `format=html` is reserved for a future Obsidian renderer and is skipped by druckform. Use it when you need LaTeX the component model can't express.

**Reserved names:** directives `raw`, `include`, `internal` and `draft` cannot be component names; params `audience` and `draft` cannot be declared (the engine consumes them as visibility attributes on every directive and `druck doctor` reports an error). An alias may set them in `defaults` (`private: { extends: base.callout, defaults: { audience: internal } }`); the directive's own attribute wins. `todo` and `todo-summary` are engine-managed: a template's own `todo`, or any alias of it, is dropped in client renders and is a lint error there. `ctx.profile` (`"client"|"internal"`) and `ctx.includeDrafts` tell a component which render it is in; hidden content never reaches a component. A template with its own `document` shell must add the frontmatter `watermark` itself (internal profile only).

**Portability:** the syntax follows the CommonMark generic-directives convention (micromark/remark-directive compatible) so the same document could later be opened by an Obsidian plugin — not part of druckform today.

**Structured frontmatter and PDF metadata:** `ctx.frontmatter` stays a flat string map (values as written; a list of plain values joined with `, `). Lists of maps and nested maps are in `ctx.frontmatterData` (`FrontmatterValue`, exported from `@druckform/core`); `base`'s `::changelog` reads `ctx.frontmatterData.changelog`. The engine sets the PDF Title/Author/Subject/Keywords/language from the frontmatter with `\hypersetup` before style and component preambles, so a template overrides it with its own `\hypersetup`.

**Glossary terms:** `ctx.glossary` (`GlossaryView`: `hasGlossary`, `keyOf`, sorted `entries`, `lookup`, `use`, `claimTargets`) and `ctx.plainContext` (true in headings, table headers, attribute-line captions and link text) drive `base`'s `:term` and `::glossary`. `RenderCtx.glossary` is required: a hand-built `RenderCtx` needs `glossary: emptyGlossaryView()` (exported from `@druckform/core`). Restyle with `\druckTermFirst` / `\druckTerm` (`\providecommand` in `base`). `glossary` is a reserved frontmatter key. Inline directive content matches brackets by balance (`:badge[a [b] c]`).

## TypeScript Component Contract

A `.ts` component **must** export three names (four if it needs a preamble):

```ts
import { z, tokenRef } from "@druckform/core";
import { Tex, raw, escapeTeX } from "@druckform/core";
import type { Component, RenderCtx, BlockElement } from "@druckform/core";

export const schema = z.object({
  title: z.string(),
  accent: tokenRef("accent"),   // preferred over meta.requiredTokens — derived automatically
});

export const meta = {
  name: "banner",               // same as the filename stem, which auto-discovery registers
  description: "Full-width banner.",
  acceptsChildren: true,
  example: ':::banner{title="Launch"}\nBody\n:::',
  // requiredTokens: ["accent"],  // legacy — still honored; unioned with tokenRef-derived set
};

export const preamble = `\\usepackage{tcolorbox}`;   // injected once, deduplicated
// `z` is re-exported from "@druckform/core" (same zod instance) so you can import
// schema + druckform helpers from one place; `import { z } from "zod";` also
// works if you prefer importing zod directly.

export const render: Component<typeof schema> = (params, children, ctx, element?) => {
  return Tex`\begin{tcolorbox}[title=${params.title}]
${raw(children)}
\end{tcolorbox}`;
};
```

**Valid `meta` keys:** `name` (required, same as the filename stem), `description` (required), `acceptsChildren` (bool), `form?` (`"inline" | "leaf" | "container" | "part"`, default `"container"`; `"part"` see Layout Parts), `ref?` (reference type, see below), `example?`, `requiredTokens?` (legacy, prefer `tokenRef`; the two are unioned).

**Escaping rules — read before splicing LaTeX:**

| Expression | When to use |
|---|---|
| `escapeTeX(s)` | raw user string (any `params.*` not going through `Tex`) |
| `` Tex`…${x}…` `` | tagged template — auto-escapes interpolations |
| `raw(x)` | wrap trusted content inside `Tex`: `children`, `ctx.token("name")`, prebuilt LaTeX |

**Preamble dedup is by trimmed exact string.** Identical preambles collapse to one; any difference, even whitespace beyond the trim, emits both and can double a `\newenvironment` into a LaTeX failure. Keep shared preamble byte-identical across components, or hoist it to a parent template.

Never put a `params.*` string into LaTeX without `escapeTeX` or `Tex` (without `raw`).

**Tokens: color name vs. switch macro.** A color token `accent` compiles to *both* a
color **named** `druckAccent` (bare name, no backslash — use in color-key args like
`colframe=druckAccent`, `\rowcolor{druckAccent}`, `druckAccent!30`) and a switch
**macro** `\druckAccent` (use in running text). `ctx.token("accent")` returns the
**macro** — splicing it into a `colframe=`/`\rowcolor{}` argument breaks. For those use
`ctx.color("accent")` → `druckAccent` (throws on an unknown colour; `doctor` counts it as
a token use). Don't hand-build `druck<Name>`.

```ts
// meta.requiredTokens: ["calloutBg", "accent"]  (a tokenRef param would be required; .default() drops its marker)
Tex`\begin{tcolorbox}[colback=${raw(ctx.color("calloutBg"))}, colframe=${raw(ctx.color("accent"))}]`
```
Declarative: `bg: { type: color, default: calloutBg }` → `{{bg}}` emits `druckCalloutBg`.

### TS execution & module resolution

`.ts` components are bundled with esbuild and imported at load time, no separate build step. `z` and `tokenRef` are both re-exported from `@druckform/core`, so schema and helpers come from one import (`import { z } from "zod"` also works).

**User templates:** `.ts` components load fine from a project or a kit with no local `node_modules` — `zod` and `@druckform/core` are resolved against the installed `@druckform/core` package, not the template dir. Two real constraints: only those two bare imports are resolved this way (anything else stays an external runtime import, so avoid other deps), and the folder must be **writable**, because each TS component is bundled to a temporary `.druckform-tmp-*.mjs` beside its source. A read-only folder loads YAML components but not TS ones.

## Declarative Component Contract (`*.component.yaml`)

```yaml
name: infobox
description: "Boxed note with optional body."
params:
  title:  { type: string, required: true }
  accent: { type: token,  required: false, default: accent }  # auto-adds to requiredTokens
slots:
  children: true
preamble: |
  \newenvironment{infobox}[2]{...}{...}
emits: |
  \begin{infobox}{{{accent}}}{{{title}}}
  {{children}}
  \end{infobox}
example: |
  :::infobox{title="Note"}
  Body text.
  :::
```

Interpolation: `string` params → `escapeTeX`-escaped; `token` params → `ctx.token(...)` macro (raw); `color` params → `ctx.color(...)` bare colour name (raw); `{{children}}` → pre-rendered child LaTeX (raw).

**Param `type` values:** only `string`, `token` and `color`. There is no `number`, `boolean`, or `enum`, use a TS component when you need enums, computed values, or logic.

## Reference Types (`:ref` targets)

A component that writes a label declares its type itself; `:ref[id]{kind=<type>}` then finds it. There is no list to extend.

| | Declare | Write the label |
|---|---|---|
| TypeScript | `meta.ref: "clause"` | `` Tex`\label{${raw(ctx.label(params.id))}}` `` |
| YAML | `ref: clause` + a param `id` | `\label{{{label}}}` |

- The label is `<type>:<sanitised id>`, with the kit's prefix if there is one. Never write the type into the LaTeX yourself.
- `ctx.label` / `{{label}}` without a type is an error. An override keeps the original's type, so it needs no `ref` of its own; for a kit's component the kit's type always applies.
- `\ref` prints the last `\refstepcounter`. Without a counter set `\@currentlabel`, as `finding` of the consulting kit does (`components/finding.ts` in github.com/druckform/consulting-kit).
- **Older templates:** a hard-coded `\label{finding:…}` no longer works with `:ref{kind=finding}`. Declare the type, use `ctx.label(id)` / `{{label}}`, and remove a custom `ref` component with a longer `kind` enum. To keep a restyled `ref`, use `kind: z.string().default("fig")` and throw when `ctx.refTypes` doesn't include it.
- `ctx.refTypes` lists the valid types. A hand-built `RenderCtx` needs `label` and `refTypes`.

## Template-Bundled Assets (`ctx.asset`, `ctx.templateDir`)

- `ctx.asset(ref)` — resolves `ref` against the defining template's dir, returns an
  **absolute** path (use directly in `\includegraphics`), auto-converts `.svg` → PDF.
  Requires `rsvg-convert` for SVG (hard error if missing — `brew install librsvg`).
  Memoized per render; throws if the file doesn't exist.
- For a component in a project's `components/`, both start from the project folder.
- `ctx.templateDir` — the raw absolute template root (for `\input`, a bundled `.sty`, fontspec `Path=...`).

```ts
return raw(`\\includegraphics[height=8mm]{${ctx.asset("logo.svg")}}`);
```

## The 4th Render Arg (`element?`)

Only populated for:
- **`block:*` components** — receives a typed `BlockElement` (`kind: "heading" | "table" | "list" | "codeblock" | "blockquote" | "image" | "hr"`).
  - **Page breaking:** base `block:table` uses `xltabular` and breaks across pages (a box such as a pull quote or figure, and a list item that opens with a table, get the non-breaking variant). A `block:table` override decides page breaking itself.
  - **Table element:** besides `alignments`, `header` and `rows`, it carries `attrs: { caption?: string; id?: string; widths?: number[]; classes: string[] }`, always present. `caption` is pre-rendered inline LaTeX, `id` is raw (label it `tab:` + `sanitizeLabelId(id)`), `widths` is present only when valid, `classes` keeps every class. An override that ignores `attrs` renders no caption.
  - **Codeblock element:** `language` and `code` as written, plus `highlighted?` (the fvextra `Verbatim` body with `commandchars`: `\druckCode{<Group>}{…}` tokens, `\druckCodeBS{}`/`LB`/`RB` for `\ { }`), `lang?` and `attrs: { highlight: number[]; numbers: boolean; firstLine: number }` (`highlight` in printed numbers: pass `firstnumber` and `highlightlines` as they are). `::code{src=…}` arrives as the same element. The engine always defines the code macros and colours (`\druckCode`, `\druckCodeStyle<Group>`, `\druckCodeBS`/`LB`/`RB`, `\druckCodeWrap`, `\druckInlineCode`, colours `druckCode<Group>`/`druckCodeHighlight` from style tokens `codeKeyword`… with fallbacks), so an override needs none of them in its own preamble and may `\renewcommand` them; base adds only `fvextra`, token line-breaking and bold line numbers. Inline code is `\druckInlineCode{…}` (default `\texttt`). See https://github.com/druckform/druckform/blob/main/docs/extend/override.md#code-blocks.
  - Frontmatter `lang:` is applied by the engine (babel in the composer), so a template that loads babel/polyglossia itself conflicts with it; `figure-numbering: section` adds `\counterwithin` after the engine core.
- **`chart`, its aliases and overrides** — receive `ChartData` (`kind: "chart-data"`: `columns`, `rows`, typeset `headerLatex`/`cellLatex`, `numberFormat`, `lang`, `tableLatex`, resolved `cols`), already validated. An override must be TypeScript with `meta.chartData: true` (declarative `chart` is an error) and keep base's attribute names; it may reuse `renderChart(params, data, ctx)`, `parseChartNumber` and `CHART_PREAMBLE`. See https://github.com/druckform/druckform/blob/main/docs/extend/override.md#charts.
- **`document` shell** — receives `DocumentLayout` (`kind: "document"`, `documentclass`, `stylePreamble`, `componentPreamble`, `frontmatter`, and `parts`, the rendered LaTeX of every part by name; component contract version `4`). The body marker is **not** a payload field — a TS shell emits the literal string `DRUCKFORM_BODY`; a declarative (YAML) shell writes `{{body}}` in its `emits:`.

**RenderCtx fields:** `ctx.token(name)` returns the LaTeX macro (e.g. `\druckAccent`); `ctx.style` exposes raw token values as `{ colors: Record<string,string>, fonts: { main?, mono? }, spacing: Record<string,string> }` — use it when you need a raw value (e.g. `ctx.style.fonts.main`), as opposed to `ctx.token(name)` which returns the macro.
  Frontmatter is available both on the payload (`element.frontmatter`) and mirrored on `ctx.frontmatter` — same `Record<string,string>`, use either. Typical title block:
  ```ts
  const fm = (el as DocumentLayout).frontmatter;
  const title = escapeTeX(fm.title ?? "");
  ```
  See https://github.com/druckform/druckform/blob/main/docs/design/page-layout.md#cover-page-logo-and-contents for the full worked example.

Guard on `kind` and fall back gracefully for `:::` components (element is undefined).

**Heading element:** `{ kind: "heading"; level: number; id?: string }`, where `id` is the heading's LaTeX label (`sec:<n>`). A `block:heading` override must emit `\label{element.id}` (after the sectioning command), or links and `:ref{kind=section}` to that heading break; `druck doctor` warns when a TS/JS override's source never reads `element.id`.

**More RenderCtx fields:** `ctx.resolveSection(target)` returns the label of the heading that `target` (`id`, `file.md#id` or `file.md`) points to, relative to the file being rendered, or `undefined`. `ctx.directiveContent` is the raw `[content]` of the inline directive being rendered (optional). Code that builds its own `RenderCtx` must supply `resolveSection`.

## Reserved Names

| Name | Rule |
|---|---|
| `block:heading`, `block:list`, `block:table`, `block:blockquote`, `block:codeblock`, `block:image`, `block:hr` | Can be overridden, not removed; no new `block:*` names allowed |
| `document` | Reserved shell; override to control page layout |

**`document` shell rules:**
- Must emit the string `DRUCKFORM_BODY` exactly where the rendered body goes.
- Must NOT emit `\documentclass` or the engine-core packages (`fontspec`, `xcolor`, `graphicx`, `hyperref`, `ulem`) — the composer injects them before your shell.
- Emit `el.stylePreamble` and `el.componentPreamble` from the payload.
- A shell missing the body marker is rejected at compose time.
- The composer also injects `\druckDiagramMaxHeight` / `\druckImageMaxHeight`
  (both default `0.82\textheight`) — `\renewcommand` either to retune the default
  cap for diagrams/images; a single graphic can override its own cap from
  Markdown with `maxheight=<n>` (fence info-string for diagrams, image title for
  `block:image`). See https://github.com/druckform/druckform/blob/main/docs/design/page-layout.md#common-changes.
- The engine core also defines `\druckLandscapeHook` (empty), which runs after
  `\begin{landscape}` of every `:::landscape` block; redefine it with
  `\renewcommand`, e.g. `\renewcommand{\druckLandscapeHook}{\thispagestyle{empty}}`.

## Layout Parts (`form: part`)

A part is a component that only the `document` shell places, such as a letterhead. Another template redraws it with a file of the same name and keeps the inherited shell.

```yaml
# templates/acme/components/letterhead.component.yaml
name: letterhead
description: "Name and address of the sender."
form: part
params: {}
emits: |
  {\raggedleft\textbf{Acme}\par {{fm.date}}\par}
```

- Give `date` a default in `template.yaml` (`frontmatter: { date: { default: "" } }`). Without one, a YAML part prints `fm.date` when the document has no date.
- TypeScript: `form: "part" as const`, `acceptsChildren: false`, `schema = z.object({})`. `render` returns a string, `""` to print nothing.
- No params, no content, no `defaults` in `template.yaml`. It can use the frontmatter, the style, `ctx.asset` and `preamble`.
- Every part is rendered once, before the shell. A YAML shell writes `{{part.letterhead}}`; a TS shell reads `element.parts.letterhead`, which is raw LaTeX, so don't escape it. A name the template doesn't have is an error.
- Parts belong to templates, also to those in a kit. A project's or kit's own `components/` can't have one, and a document that writes `::letterhead` is an error.
- Place every part in all cases and let the part decide whether it prints something. `doctor` renders the shell with the frontmatter defaults and sample text for required keys, or with the defaults alone if the shell rejects the sample text, and reports each part the checked template adds or redraws that the shell doesn't place. A part placed only under a condition can be reported wrongly.

Worked example: https://github.com/druckform/druckform/blob/main/docs/design/page-layout.md#parts-that-other-templates-can-change

## Mermaid Diagrams

- Labels render as SVG `<text>` (druckform sets `htmlLabels:false`) — librsvg can't
  render the `<foreignObject>` HTML Mermaid emits by default. **Rich HTML in
  labels (bold, links, `<br>`) is not supported**; use plain text.
- Brand colours: `diagrams.mermaid.themeVariables` (inline) or
  `diagrams.mermaid.themeVariablesRef` (JSON file beside the style). Either one
  forces Mermaid's `base` theme; `theme` alone picks a named theme.

## Auto-Discovery & Registration

Drop a file in a template's `components/` directory — no `template.yaml` edit needed:
- `banner.ts` → registered as `banner` (keep `meta.name` the same as the stem).
- `banner.component.yaml` → registered under its `name:` field.
- `block:*` names are **never** auto-discovered; register them explicitly in `template.yaml`.

Explicit `template.yaml` entries win over auto-discovered files (use for `defaults:` or partial `extends:`). A file that `overrides:` names is not registered as the template's own component.

**Template rules:** every template extends `base`, directly or through another template (`druck new template` writes `extends: base`). It keeps all components of `base`: redraw them, but `<name>: null` on one is an error. It can't be named `base` or declare a frontmatter field `use`. An override must accept every param and value of the original; `doctor` checks that, so look at the original's params first.

## Quick Reference: Template Override Mechanisms

| Goal | `template.yaml` entry |
|---|---|
| New component | `source: components/banner.ts` |
| Change only defaults | `extends: base.infobox` + `defaults: { accent: warning }` |
| Override a component that has aliases | override only the target (`callout`); `note`/`tip`/`warning`/`danger`/`infobox` follow it, no re-declaring |
| Remove a component of a parent template | `banner: null` (an error for everything in `base`) |
| Redraw a kit's component | `overrides: { consulting: { finding: { source: components/finding.component.yaml } } }` |
| Other defaults for a kit's component | `overrides: { consulting: { exec-summary: { defaults: { title: Summary } } } }` |
| Alias of a kit's component | `extends: consulting.finding` + `defaults:` (works only in documents with that kit; `doctor` activates the kit itself, so it passes there) |
| Redraw a part of the page layout | `components/letterhead.component.yaml` with `form: part`; no entry needed |
| Override block renderer | `"block:table": { source: components/block-table.ts }` |

## Kits

A kit adds components to any template; the document activates it with `use: [consulting]`. A template can't activate a kit. It can redraw its components with `overrides:` (kit name → the kit's own component name, never a prefix → `source` and/or `defaults`). Overrides have no effect while the kit isn't active. A plain `finding:` entry or a `components/finding.ts` that `overrides:` doesn't name is an error while the kit is active. `null` is not allowed. See https://github.com/druckform/druckform/blob/main/docs/extend/override.md#components-of-kits.

**An override of `finding` must also** write its label (`{{label}}` / `ctx.label`, never a fixed `\label{finding:…}`, which breaks `:ref` under a kit prefix), set `\@currentlabel`, and add the `\addcontentsline{fnd}{finding}{…}` entry for `::findings-summary`. `doctor` can't check that: render a document with a finding, a `:ref` and the summary. It also can't compare two regex patterns or params behind `z.preprocess`.

**Kit format:** `package.json` (`name`, `version`, `description`, `druckform.versions` with the druckform minors it was tested with, optional `druckform.permissions` and `druckform.latex`), optional `kit.yaml` (`tokens.colors`, `tokens.spacing`, `frontmatter`, `components`), `components/`, optional `templates/<name>/`. A kit can't define `document`, `block:*`, reserved directives, or anything `base` has. It must not change the page through raw LaTeX, and should prefix its macros, environments and counters with its name. See https://github.com/druckform/druckform/blob/main/docs/kits/create.md.

**Making a kit:**

| Step | Command |
|------|---------|
| Create | `druck kit new <name> [--dir <folder>]`: `package.json`, `kit.yaml`, a template, a component, `example.md`, README |
| Check | `druck kit check [folder]`: the checks of `kit add`, then renders `example.md` |
| Pack | `druck kit pack [folder] [--out <file>]`: the `.tgz` to publish (`npm publish <file>.tgz`) or hand out |
| Try it | `druck kit add -g file:<kit folder>` (or the `.tgz`) and render a document with `use:` |

- `--skill`: the kit goes into `kit/` and a `skill/SKILL.md` is added; `druck kit pack --skill <dir>` writes `<dir>/kit.tgz`. The skill runs `druck kit add -g file:<skill folder>/kit.tgz` before rendering.
- `--plugin [--standalone]`: the kit goes into `kit/` and the folder becomes a Claude Code plugin (`.claude-plugin/plugin.json`, a one-plugin `marketplace.json`, the company skill in `skills/<short>/SKILL.md`). `druck kit pack --plugin <dir>` writes `<dir>/kit.tgz` and sets the plugin's version to the kit's, because Claude Code delivers new plugin files only when that version changes. Raise the version in `kit/package.json` for every change you ship.
- A plugin without `--standalone` depends on the `druckform` plugin; that works in Claude Code (CLI, desktop Code tab, VS Code). `--standalone` copies druckform's own skill into `skills/druckform/` for other surfaces, and `pack --plugin` replaces that copy with the current one. Don't edit the copy; company rules go into the company skill.
- An unchanged `kit.tgz` is recognised by its content, wherever it lies: adding it again installs nothing and asks for no approval. A kit with code asks each user once for approval of its permissions (`druck approve` in a terminal; Claude never approves).
- Code components run locally only on Node 26+, otherwise with `--engine docker`.

## Common Mistakes

| Symptom | Fix |
|---|---|
| `Missing required style token 'X'` | Add token to style; note `fonts.main` → required name `fontMain`, not `main` |
| `reserved 'block:' namespace … unknown component` | Remove `block:` prefix from your custom component name |
| `Component X extends unknown parent` | Check `extends: base.X` target exists in parent template |
| garbled special chars in PDF | Wrap `params.*` in `escapeTeX(...)` or use `Tex` without `raw` |
| preview renders nothing | Omitted `meta.example` and no `--params`/`--children` — add `example` to `meta` |
| `Template 'x' must extend 'base'` | Add `extends: base` to `template.yaml` |
| `cannot remove 'x': it is a component of 'base'` | Delete the `null` entry, or redraw the component |
| doctor: `the page layout 'document' doesn't place the part 'x'` | Use one of the part names it lists, or place the part in your own `document` |
| doctor: `the override does not accept everything the original component accepts` | Add the param or value it names |
| `has its own entry for 'x', which is a component of the active kit` | Move the entry to `overrides:` or rename it |

## References

- Full contract and worked examples: https://github.com/druckform/druckform/blob/main/docs/extend/component-code.md (components), https://github.com/druckform/druckform/blob/main/docs/design/templates.md (templates), https://github.com/druckform/druckform/blob/main/docs/extend/override.md#markdown-elements (block elements)
- Canonical copy-paste starting points: https://github.com/druckform/druckform/blob/main/docs/reference/components.md, and https://github.com/druckform/druckform/blob/main/docs/extend/override.md for a `block:table` override
