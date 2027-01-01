---
title: The consulting kit
description: Write audit and assessment reports with findings, a summary and appendices.
---

The consulting kit has components for reports on checks and audits: findings with a severity, a list of all findings, a summary and appendices.

Install it in your [project](../design/projects.md), or with `-g` for all your documents:

```bash
druck kit add @druckform/consulting-kit
```

`kitchen.md`:

```markdown
---
title: Kitchen check
author: Ada Example
use: [consulting]
---

:::exec-summary
We checked the kitchen of the corner café on 3 March and found
two problems. The fridge needs a repair before the café opens.
:::

::findings-summary

# Findings

:::finding{severity=high id=F-01 title="The fridge is too warm"}
The fridge holds 9 °C. The limit is 7 °C.

:::impact
Milk spoils before its date.
:::

:::evidence
- 8:00: 9 °C
- 12:00: 10 °C
:::

:::recommendation
Replace the door seal and measure again after one day.
:::
:::

:::finding{severity=low id=F-02 title="The cleaning plan is out of date"}
The plan on the wall is from last year.
:::

# Next steps

Repair the fridge first, see :ref[F-01]{kind=finding}.

::appendix

# Measurements

| Time  | Temperature |
|-------|------------:|
| 8:00  |        9 °C |
| 12:00 |       10 °C |
```

Render it:

```bash
druck render kitchen.md
```

With Docker this works on every supported version of Node. `druck lint` [needs Node 26](use.md#kits-with-code-need-node-26) for documents with this kit.

## Components

| Component | Prints |
|---|---|
| `:::finding` | a finding with its id, severity and title |
| `:::impact`, `:::evidence`, `:::recommendation` | the parts of a finding, each with a small heading |
| `::findings-summary` | a list of all findings with their pages |
| `:::exec-summary` | a summary across the whole width, with a heading |
| `::appendix` | nothing itself. The `#` headings after it are numbered A, B, C. |

### Options of a finding

All three are required:

| Option | Values |
|---|---|
| `severity` | `critical`, `high`, `medium` or `low` |
| `id` | a name of your choice, such as `F-01` |
| `title` | a short sentence, without Markdown |

druckform doesn't number findings. The ids stay the same when you add a finding, so you can quote them in emails and tickets.

`:ref[F-01]{kind=finding}` prints the id as a link to the finding.

The parts are optional, and you can put them in any order. They work best inside a finding.

### Options of the summary

| Option | Default | Meaning |
|---|---|---|
| `title` | Executive Summary | the heading |
| `accent` | `accent` | the colour of the line above it, by its name in the style |

### Language

The words "Impact", "Evidence", "Recommendation", "Findings Summary" and the severities are always in English, whatever the `lang` of the document. Only the title of the summary can be changed in the document.

## Change the look

The kit works with every template. Its colours are `severityCritical`, `severityHigh`, `severityMedium` and `severityLow`. Set them like any other colour in a [style](../design/styles.md):

```yaml
tokens:
  colors:
    severityHigh: "#8E24AA"
```

In your own [template](../design/templates.md), `overrides` changes the components of a kit. This template gives the summary another title:

```yaml
name: cafe
description: "Documents of the corner café."
extends: base
overrides:
  consulting:
    exec-summary:
      defaults: { title: In short }
```

To [redraw a component](../extend/override.md#components-of-kits), write it as a file in the template's folder and name the file instead of `defaults`:

```yaml
overrides:
  consulting:
    finding: { source: components/finding.ts }
```

The [samples on this site](https://github.com/druckform/druckform/tree/main/site/samples/templates/druckform) do this for the findings and their list. `druck doctor` checks that your version accepts everything the original does.
