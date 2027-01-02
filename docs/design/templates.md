---
title: Templates
description: Choose a template, or make your own with your colours, fonts and components.
---

A template decides how a document looks and which components it has. You can use a bundled one or build your own on top of it.

Your own template goes into a [project](projects.md), a folder with a `druckform.yaml`. Create both:

```bash
mkdir offers
cd offers
echo "template: cafe" > druckform.yaml
druck new template --name cafe
```

The last command writes `templates/cafe/template.yaml`. Replace its content:

```yaml
name: cafe
description: "Documents of the corner café."
extends: base
style:
  tokens:
    colors:
      accent: "#00695C"
      warning: "#C75B12"
    fonts:
      main: "Noto Serif"
frontmatter:
  title: { required: true }
components:
  note:
    extends: base.note
    defaults: { accent: warning }
  allergens:
    extends: base.callout
    defaults: { variant: danger, title: Allergens }
    description: "Lists the allergens of a dish."
    example: |
      :::allergens
      Milk, nuts
      :::
```

Write a document, `offer.md`:

```markdown
---
title: Breakfast for the spring fair
---

# Menu

Porridge with apple, and filter coffee.

:::allergens
Milk and nuts.
:::

:::note{title="Delivery"}
We arrive at 7:00.
:::
```

Check the template, then render the document:

```bash
druck doctor --template cafe
druck render offer.md
```

The PDF has the café's colours and font. Notes have an orange title, and `:::allergens` prints a red callout with a fixed title.

## Choose a template

`druck templates` lists the templates you can use. Three come with druckform:

| Template | For |
|---|---|
| `base` | all documents, used if you name no other |
| `report` | the same look as `base`. Only the callout `infobox` has the colour `warning`. |
| `examples` | authors of templates, as sample code for a table. Its tables have no captions. |

Name the template in one of these places:

| Place | Applies to |
|---|---|
| `--template cafe` | one render |
| `template: cafe` in the frontmatter | one document |
| `template: cafe` in `druckform.yaml` | all documents in the project |

The one further up counts. [Kits](../kits/use.md) can contain templates too.

Every template has all components of `base`, such as callouts, figures and charts. A document that uses only those works with any template.

## What goes into template.yaml

| Key | Required | Content |
|---|---|---|
| `name` | yes | the name that documents use |
| `extends` | yes | the template it builds on: `base`, another template or a template from a kit |
| `description` | no | a sentence for the list of templates |
| `style` | no | colours, fonts and margins, written as in a [style file](styles.md) |
| `frontmatter` | no | keys for the start of a document |
| `components` | no | changed and new components |
| `overrides` | no | changes to components of a kit, see [the consulting kit](../kits/consulting.md#change-the-look) |

Your template takes over everything from the one it extends. Write down only what is different.

### Frontmatter

Under `frontmatter` you can require a key or give it a default value:

```yaml
frontmatter:
  title: { required: true }
  date: { default: "" }
```

`druck lint` reports a document without a title:

```
[error] frontmatter: Missing required frontmatter 'title'
```

The bundled templates print `title`, `subtitle`, `author` and `date`. To print a key of your own, such as a phone number, change the [page layout](page-layout.md).

### Components

An entry under `components` takes an existing component and sets its options. `extends` names the template and the component.

- With the name of an existing component, as in `note`, it changes the defaults. An option in the document still takes priority.
- With a new name, as in `allergens`, it adds a component. The original stays as it is.

[Redraw components and Markdown elements](../extend/override.md#change-defaults) has more examples. If you change `callout`, the callouts `note`, `tip`, `warning` and `danger` change with it.

You can't remove components of `base`.

## Redraw a component

This needs some LaTeX. [Your first component](../extend/first-component.md) explains the files, and [Redraw components and Markdown elements](../extend/override.md) covers tables, code and charts. To change how a component looks, put a file with its name into the `components` folder of the template. druckform finds it there without an entry in `template.yaml`.

This file prints badges in white on a coloured background. `templates/cafe/components/badge.component.yaml`:

```yaml
name: badge
description: "A status label on a coloured background."
form: inline
params:
  accent: { type: color, required: false, default: accent }
slots:
  children: true
emits: '\colorbox{{{accent}}}{\textcolor{white}{\textbf{{{children}}}}}'
example: |
  Status: :badge[DRAFT]
```

`emits` is the LaTeX code. druckform puts the value of an option in place of `{{accent}}` and the text of the badge in place of `{{children}}`. In `{{{accent}}}`, the outer braces belong to LaTeX.

Keep all options of the original, so that documents that use them still work.

## Check with druck doctor

`druck doctor --template cafe` checks a template without a document. If everything is fine, it prints:

```
✓ Template 'cafe' looks healthy.
```

Otherwise it names the component and the problem. Here the option `accent` is missing from the badge:

```
[error] badge: the override does not accept everything the original component accepts: missing param 'accent'
```

A component with `form: part`, such as a letterhead, prints only if the page layout places it. `doctor` reports one that your template adds or redraws and the layout doesn't place, for example because of a typing mistake in its name. [Parts](page-layout.md#parts-that-other-templates-can-change) explains how the two belong together.

`doctor` doesn't typeset anything, so it misses mistakes in the LaTeX code and names of colours that don't exist. Render a document that uses every component you changed, and look at the PDF.

## Use a template in several folders

A template in a project works only there. To use it in all your documents or to give it to others, [put it into a kit](../kits/create.md#move-a-template-into-a-kit).

For a larger example, look at the [project with the samples on this site](https://github.com/druckform/druckform/tree/main/site/samples). It has its own fonts, page layout and callouts.
