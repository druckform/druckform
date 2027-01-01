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

druckform fills in these parts:

| Part | Content |
|---|---|
| `{{stylePreamble}}` | colours, fonts and margins of the style |
| `{{componentPreamble}}` | LaTeX code that the components need |
| `{{body}}` | the text of the document |
| `{{fm.title}}` | the key `title` from the start of the document. Any other key works the same way. |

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
