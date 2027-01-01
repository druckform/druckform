---
title: Styles
description: Change the colours, fonts and margins of your documents with a style file.
---

A style file sets the colours, fonts and margins of your documents. You need no LaTeX for it.

`brand.yaml`:

```yaml
tokens:
  colors:
    accent: "#00695C"
    warning: "#C75B12"
  fonts:
    main: "Noto Serif"
    mono: "Noto Sans Mono"
  page:
    size: a4
    margin: "2.5cm"
    left: "3cm"
```

Render a document with it:

```bash
druck render offer.md --style brand.yaml
```

Every setting is optional. What you leave out keeps the value of the template.

## Where the style goes

| Place | Applies to |
|---|---|
| `--style brand.yaml` | one render |
| `style: brand.yaml` in `druckform.yaml` | all documents in a [project](projects.md) |
| `style:` in `template.yaml` | all documents with that [template](templates.md) |

If several of them set the same value, the one further up in this table counts.

## Colours

Write a colour as `#` and six hex digits, in quotation marks. These are the colours that the bundled templates use most:

| Name | Used for |
|---|---|
| `accent` | the titles of `note` and `tip` callouts, badges, pull quotes, the first series of a chart |
| `warning` | the title of `warning` callouts |
| `danger` | the title of `danger` callouts |
| `todo` | the boxes around todos |
| `watermark` | the watermark |
| `codeKeyword`, `codeString`, `codeComment` | keywords, strings and comments in code blocks |

[Style settings](../reference/style.md#colours) lists all colours with their defaults.

You can add colours of your own and use them in a document by name. Use only letters in the name:

```yaml
tokens:
  colors:
    milk: "#8D6E63"
```

```markdown
Status: :badge[NEW]{accent=milk}
```

Kits can have more colours. The severity colours of the [consulting kit](../kits/consulting.md#change-the-look) are an example.

## Fonts

`main` is the font of the text and the headings, `mono` the font of code. With Docker, you can choose from the fonts in druckform's image:

| Kind | Fonts |
|---|---|
| with serifs | Noto Serif, Liberation Serif |
| without serifs | Noto Sans, Liberation Sans |
| for code | Noto Sans Mono, Liberation Mono |

The image also has Noto fonts for many other scripts, such as Noto Sans Arabic and Noto Sans Devanagari. Without a font setting, documents use Latin Modern.

If you typeset without Docker, you can use any font that is installed on your computer. A font that is missing stops the render with "The font ... cannot be found".

To use font files of your own, such as your company's font, put them [in a template](page-layout.md#use-your-own-fonts).

Options for a font go next to its name. This makes the text a little smaller:

```yaml
tokens:
  fonts:
    main: { name: "Noto Sans", options: "Scale=0.9" }
```

`options` takes the options of the LaTeX package [fontspec](https://ctan.org/pkg/fontspec).

## Page size and margins

| Setting | Values | Meaning |
|---|---|---|
| `size` | `a4`, `letter` | paper size |
| `margin` | a length such as `"2.5cm"` or `"1in"` | all four margins |
| `top`, `bottom`, `left`, `right` | a length | one margin, takes priority over `margin` |

The bundled templates use A4 with margins of 2.5 cm.

## Spacing

Distances between paragraphs and around headings belong to the page layout. Settings under `spacing` have an effect only in templates and components that use them, and the bundled ones don't. [Page layout](page-layout.md#common-changes) shows how to set the distance between paragraphs.

## Colours of diagrams

Mermaid has ready-made colour themes: `default`, `neutral`, `forest` and `dark`.

```yaml
tokens: {}
diagrams:
  mermaid:
    theme: forest
```

`tokens` is required in every style file, even if it is empty.

To use your own colours, set `themeVariables` instead of `theme`:

```yaml
tokens: {}
diagrams:
  mermaid:
    themeVariables:
      primaryColor: "#E0F2F1"
      primaryBorderColor: "#00695C"
      primaryTextColor: "#1A1A1A"
      lineColor: "#00695C"
```

The Mermaid documentation lists [all variables](https://mermaid.js.org/config/theming.html). A style with `mermaid` settings replaces all `mermaid` settings of the template.

## Find mistakes

`druck lint` checks the style too:

```bash
druck lint offer.md --style brand.yaml
```

A colour that isn't written correctly looks like this:

```
[error] style: Invalid style.yaml: /tokens/colors/accent must match pattern "^#[0-9A-Fa-f]{6}$"
```

The message always says `style.yaml`, whatever the name of your file. Missing fonts show up only when you render.
