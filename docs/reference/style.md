---
title: Style settings
description: Every setting of a style file with its default and effect.
---

A style file sets colours, fonts, margins and the colours of diagrams. [Styles](../design/styles.md) shows how to use one.

```yaml
tokens:
  colors:
    accent: "#00695C"
    codeKeyword: "#8E24AA"
  fonts:
    main: "Noto Serif"
    mono: { name: "Noto Sans Mono", options: "Scale=0.9" }
  page:
    size: a4
    margin: "2.5cm"
    left: "3cm"
  spacing:
    blockGap: "0.6em"
diagrams:
  mermaid:
    theme: neutral
```

| Key | Required | Content |
|---|---|---|
| `tokens` | yes | colours, fonts, page and lengths. Write `tokens: {}` if you set none. |
| `diagrams` | no | settings for Mermaid |
| `$schema` | no | the path of a JSON Schema, for editors. druckform ignores it. |

Any other key is an error. Everything you leave out keeps the value of the project, the template or a kit. `style` in `template.yaml` takes the same keys.

## Colours

`tokens.colors` takes names and values. A value is `#` and six hex digits, in quotation marks. The defaults are those of `base`.

| Name | Default | Used for |
|---|---|---|
| `accent` | `#2E5AAC` | titles of `callout`, `note`, `tip` and `infobox`, badges, the line of pull quotes, the first series of a chart |
| `warning` | `#B26A00` | the title of `warning` callouts |
| `danger` | `#B00020` | the title of `danger` callouts |
| `todo` | `#F5C518` | the boxes around todos |
| `watermark` | `#D9D9D9` | the watermark |

Add your own colours under any name made of letters. Components take them by name, as in `:badge[NEW]{accent=milk}`.

### Colours of code

| Name | Default | Used for |
|---|---|---|
| `codeKeyword` | `#8B1A8B` | keywords and tag names |
| `codeString` | `#0A7A2F` | strings |
| `codeComment` | `#6A737D` | comments, which also print in italics |
| `codeNumber` | `#0550AE` | numbers |
| `codeFunction` | `#6F42C1` | names of functions |
| `codeType` | `#B35900` | names of types and built-in functions |
| `codeMeta` | `#1A5FB4` | decorators, keys in YAML and JSON, section names |
| `codeVariable` | `#953800` | variables, properties and parameters |
| `codeAdded` | `#116329` | added lines in a `diff` |
| `codeRemoved` | `#B3261E` | removed lines in a `diff` |
| `codeHighlight` | a light shade of `accent` | the background of marked lines |

### Colours of charts

| Name | Default | Used for |
|---|---|---|
| `chartUp` | `#009E73` | steps up in a waterfall chart |
| `chartDown` | `#D55E00` | steps down in a waterfall chart |
| `chartTotal` | grey | the start and the totals in a waterfall chart |
| `riskLow` | `#81C784` | low risks in a risk matrix |
| `riskMid` | `#FFE082` | medium risks in a risk matrix |
| `riskHigh` | `#E57373` | high risks in a risk matrix |

The colours between the three of the risk matrix are mixed from them. The other charts start with `accent` and go on with a fixed set of colours. Choose others for a single chart with [`colors`](components.md#chart).

## Fonts

| Setting | Default | Used for |
|---|---|---|
| `fonts.main` | Latin Modern | text and headings |
| `fonts.mono` | Latin Modern Mono | code |

Write the name of an installed font, or `name` and `options`. `options` takes the options of the LaTeX package [fontspec](https://ctan.org/pkg/fontspec). [Styles](../design/styles.md#fonts) lists the fonts in the Docker image. There is no setting for a third font.

If bold text prints in normal weight, the font is a variable font, with all weights in a single file. `AutoFakeBold` thickens the letters instead:

```yaml
tokens:
  fonts:
    main: { name: "Noto Sans", options: "AutoFakeBold=2.2" }
```

The fonts in the Docker image don't need this. They have a bold of their own, which looks better.

## Page

| Setting | Default | Meaning |
|---|---|---|
| `page.size` | `a4` | `a4` or `letter` |
| `page.margin` | `2.5cm` | all four margins |
| `page.top`, `page.bottom`, `page.left`, `page.right` | `page.margin` | one margin |

Lengths have a unit, such as `"2.5cm"` or `"1in"`.

## Spacing

`tokens.spacing` takes names and lengths. Nothing in `base` uses them. They have an effect in [templates](../design/page-layout.md#common-changes) and components that ask for them by name. Use only letters in the names.

## Diagrams

These settings are under `diagrams.mermaid`:

| Setting | Default | Meaning |
|---|---|---|
| `theme` | `default` | `default`, `neutral`, `forest` or `dark` |
| `themeVariables` | none | your own colours, by the [names that Mermaid uses](https://mermaid.js.org/config/theming.html) |
| `themeVariablesRef` | none | a JSON file with the same content, for colours that several styles share |

If a style has the key `mermaid`, it replaces all of `mermaid` in weaker styles, not single values.

`themeVariables` takes priority over `themeVariablesRef`, and both take priority over `theme`. The path of the file starts at the folder of the style file. For a style in a template, it starts at the folder of `--style`, or else at the folder of the images.

```json
{ "primaryColor": "#FFE0B2", "primaryBorderColor": "#C75B12", "lineColor": "#C75B12" }
```

PlantUML diagrams don't take colours from the style.

## Names in LaTeX

If you write a component or a page layout, use the settings by these names:

| Setting | In LaTeX | In `requiredTokens` |
|---|---|---|
| `colors.accent` | the colour `druckAccent`, and the command `\druckAccent`, which switches to it | `accent` |
| `spacing.blockGap` | the length `\druckBlockGap` | `blockGap` |
| `fonts.main`, `fonts.mono` | the fonts of the document | `fontMain`, `fontMono` |

The first letter becomes a capital. A colour and a length must not have the same name.
