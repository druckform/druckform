---
title: Page layout
description: Set margins, header, footer and cover page, and use your own logo and fonts.
---

You can give your documents a header, a footer and a cover page of your own. Everything on this page except the margins needs some LaTeX, and it goes into your own [template](templates.md).

Often you need less:

- Paper size and margins are settings in the [style](styles.md#page-size-and-margins).
- A plain cover page and a table of contents are settings at the [start of the document](../write/language-and-metadata.md#title-and-contents).

## Header and footer

The component `document` holds the layout of the page. This one prints a header with a name and the date, and a footer with the title and the page number. Save it in your template as `templates/cafe/components/document.component.yaml`:

```yaml
name: document
description: "Header with the café's name, footer with the page number."
params: {}
emits: |
  {{stylePreamble}}
  {{componentPreamble}}
  \usepackage{fancyhdr}
  \pagestyle{fancy}
  \fancyhf{}
  \fancyhead[L]{Corner café}
  \fancyhead[R]{{{fm.date}}}
  \fancyfoot[L]{{{fm.title}}}
  \fancyfoot[R]{Page \thepage}
  \begin{document}
  {\noindent\Huge\bfseries {{fm.title}}\par}
  \vspace{1.5em}
  {{body}}
  \end{document}
```

Add both keys to `template.yaml`:

```yaml
frontmatter:
  title: { required: true }
  date: { default: "" }
```

Without the default, a document that has no date would show `fm.date` in the header.

Check the template and render a document:

```bash
druck doctor --template cafe
druck render offer.md
```

druckform replaces the words in double braces:

| Written | Replaced by |
|---|---|
| `{{stylePreamble}}` | colours, fonts and margins of the style |
| `{{componentPreamble}}` | LaTeX code that the components need |
| `{{body}}` | the text of the document |
| `{{fm.title}}` | the key `title` from the start of the document. Any other key works the same way. |
| `{{part.letterhead}}` | [a part that other templates can change](#parts-that-other-templates-can-change), if the template has one |

Keep the first three, in this order. Everything else is yours. Don't write `\documentclass`, because druckform adds it.

Your layout replaces the one of `base` completely. The layout above therefore ignores `subtitle`, `author`, `cover`, `toc` and `watermark`. The next section shows how to support them.

`fancyhdr` is a LaTeX package. druckform downloads packages that its Docker image doesn't contain, so the render needs an internet connection.

## Cover page, logo and contents

A YAML file can't decide whether to print something. For that, write the layout in [TypeScript](../extend/component-code.md). This one has a logo and supports `cover` and `toc`.

Delete `document.component.yaml`, put your logo next to `template.yaml` as `logo.svg`, and save this as `templates/cafe/components/document.ts`:

```ts
import {
  type BlockElement,
  type DocumentLayout,
  escapeTeX,
  type RenderCtx,
} from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "document",
  description: "Logo in the header, and a cover page.",
  acceptsChildren: true,
};

export function render(
  _params: unknown,
  _children: string,
  ctx: RenderCtx,
  element?: BlockElement | DocumentLayout,
): string {
  if (element?.kind !== "document") return "DRUCKFORM_BODY";

  const logo = ctx.asset("logo.svg");
  const title = escapeTeX(ctx.frontmatter.title ?? "");
  const date = escapeTeX(ctx.frontmatter.date ?? "");

  const cover = [
    "\\thispagestyle{empty}",
    `\\noindent\\includegraphics[height=20mm]{${logo}}\\par`,
    "\\vspace*{60mm}",
    `{\\noindent\\Huge\\bfseries\\color{druckAccent} ${title}\\par}`,
    "\\vspace{5mm}",
    `{\\noindent\\large ${date}\\par}`,
    "\\clearpage",
  ];
  const heading = [`{\\noindent\\Huge\\bfseries ${title}\\par}`, "\\vspace{1.5em}"];
  const contents = ["\\tableofcontents", "\\clearpage"];

  return [
    element.stylePreamble,
    element.componentPreamble,
    "\\usepackage{fancyhdr}",
    "\\pagestyle{fancy}",
    "\\fancyhf{}",
    `\\fancyhead[L]{\\includegraphics[height=6mm]{${logo}}}`,
    `\\fancyhead[R]{${title}}`,
    "\\fancyfoot[R]{\\thepage}",
    "\\setlength{\\headheight}{20pt}",
    "\\begin{document}",
    ...(ctx.frontmatter.cover === "true" ? cover : heading),
    ...(ctx.frontmatter.toc === "true" ? contents : []),
    "DRUCKFORM_BODY",
    "\\end{document}",
  ].join("\n");
}
```

- `DRUCKFORM_BODY` is the place for the text of the document.
- `ctx.asset` gives the path of a file or folder in the template's folder. Images can be SVG, PDF, PNG or JPEG.
- `ctx.frontmatter` holds the keys from the start of the document, all as text. That is why the code compares with `"true"`.
- `escapeTeX` makes characters such as `&` and `%` safe for LaTeX. Use it for everything that comes from the document.
- `druckAccent` is the colour `accent` of the style. Each colour has such a name: `druck` and the name with a capital letter.

You don't have to install anything for the two imports.

With this document you get a cover page, a page with the contents, and the text:

```markdown
---
title: Breakfast for the spring fair
date: 1 May 2027
cover: true
toc: true
---

# Menu

Porridge with apple, and filter coffee.
```

## Use your own fonts

Put the font files into a folder `fonts` in the template and load them in `document.ts`, after `element.componentPreamble`. This example expects `Archivo-Regular.ttf`, `Archivo-Bold.ttf` and `Archivo-Italic.ttf`:

```ts
`\\setmainfont{Archivo}[Path=${ctx.asset("fonts")}/, Extension=.ttf,`,
"  UprightFont=*-Regular, BoldFont=*-Bold, ItalicFont=*-Italic]",
```

`*` stands for the name in the first braces. `\\setmonofont` does the same for the font of code. Use one file for each weight, because LaTeX often finds no bold in a variable font. If you only have a variable font, [`AutoFakeBold`](../reference/style.md#fonts) helps. Check that the licence of the font lets you pass the files on.

## Parts that other templates can change

If several templates share a page layout, one of them often needs another letterhead or footer. Make the letterhead a part: a component that only the page layout can place. Another template can then redraw it and keep the rest of the layout.

This example has two templates. `house` holds the layout and a plain letterhead. `catering` builds on it and has a letterhead of its own. Both go into a [project](projects.md), a folder with a file named `druckform.yaml`, which can be empty:

```bash
mkdir letters
cd letters
touch druckform.yaml
mkdir -p templates/house/components templates/catering/components
```

`templates/house/template.yaml`:

```yaml
name: house
description: "Letters of the corner café."
extends: base
frontmatter:
  title: { required: true }
```

`templates/house/components/document.component.yaml` places the part with `{{part.letterhead}}`:

```yaml
name: document
description: "Letterhead, title and text, with the page number at the bottom."
params: {}
emits: |
  {{stylePreamble}}
  {{componentPreamble}}
  \pagestyle{plain}
  \begin{document}
  {{part.letterhead}}
  \vspace{2em}
  {\noindent\Large\bfseries {{fm.title}}\par}
  \vspace{1em}
  {{body}}
  \end{document}
```

`templates/house/components/letterhead.component.yaml` draws it:

```yaml
name: letterhead
description: "Name and address of the café."
form: part
params: {}
emits: |
  {\raggedleft\textbf{Corner café}\\ Market Street 4, 10115 Berlin\par}
```

`templates/catering/template.yaml`:

```yaml
name: catering
description: "Letters of the catering team."
extends: house
```

`templates/catering/components/letterhead.component.yaml` has the same name and replaces the letterhead of `house`:

```yaml
name: letterhead
description: "Name of the catering team between two lines."
form: part
params: {}
emits: |
  {\color{druckAccent}\noindent\rule{\linewidth}{1pt}\par
  \centering\Large\bfseries Corner café catering\par
  \noindent\rule{\linewidth}{1pt}\par}
```

Write a document, `letter.md`:

```markdown
---
title: Your order for the spring fair
---

Thank you for your order. We deliver on 1 May at 7:00.
```

Check both templates and render the document with each:

```bash
druck doctor --template house
druck doctor --template catering
druck render letter.md --template house --out house.pdf
druck render letter.md --template catering --out catering.pdf
```

Both PDFs have the same layout, and only the letterhead differs.

A part has no options and no content. It can use the keys from the start of the document, such as `{{fm.date}}`, and `preamble`. Give such a key a default in `template.yaml`, for example `date: { default: "" }`. Without one, a document that has no date prints "fm.date", and `druck doctor` doesn't report it.

A document can't write `::letterhead`, and only templates can have parts, so the components of a project or a kit can't be one. The templates in a kit can have them.

In TypeScript, a part has `form: "part" as const` in `meta`, `acceptsChildren: false` and `schema = z.object({})`. A layout in TypeScript finds the LaTeX code of the part in `element.parts.letterhead`.

Place every part in all cases, also if it may print nothing. Let the part decide that. If a layout places a part only under a condition, for example if a key is set, `druck doctor` may report that the part isn't placed. It renders the layout with the default values of the template and a sample text for each required key, or with the default values only if the layout rejects the sample text.

## Common changes

Put these lines after `{{componentPreamble}}`, or after `element.componentPreamble` in TypeScript with every `\` doubled.

| Change | LaTeX |
|---|---|
| Headings without numbers | `\setcounter{secnumdepth}{0}` |
| Space between paragraphs instead of an indent | `\setlength{\parindent}{0pt}\setlength{\parskip}{0.6em}` |
| Coloured links | `\hypersetup{colorlinks, urlcolor=druckAccent, linkcolor=druckAccent}` |
| Greatest height of images | `\renewcommand{\druckImageMaxHeight}{0.5\textheight}` |
| Greatest height of diagrams | `\renewcommand{\druckDiagramMaxHeight}{0.5\textheight}` |
| No header and footer on landscape pages | `\renewcommand{\druckLandscapeHook}{\thispagestyle{empty}}` |
| First use of a glossary term in bold | `\renewcommand{\druckTermFirst}[1]{\textbf{#1}}` |
| Heading of the list of todos | `\renewcommand{\druckTodoSummaryTitle}{Still open}` |
| Word before the page number of a link | `\renewcommand{\druckPageRefText}{page}` |

To change margins in LaTeX, use `\geometry{top=4cm}`. druckform has already loaded the package `geometry`, and loading it again with options stops the render.

To let a style file set a distance, give it a name under `spacing`:

```yaml
tokens:
  spacing:
    blockGap: "0.6em"
```

In LaTeX the length is called `\druckBlockGap`, for example `\setlength{\parskip}{\druckBlockGap}`. Use only letters in the name.
