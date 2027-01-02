---
title: Your first component
description: Write a component in YAML, preview it on its own and use it in a document.
---

You can add a component of your own to your documents, with the layout you want. You need some LaTeX, but no programming language.

This page makes a recipe box with a title, a time and steps. Create a [project](../design/projects.md) and an empty component in it:

```bash
mkdir cafe
cd cafe
touch druckform.yaml
druck new component --name recipe --format yaml --accepts-children
```

The last command writes `components/recipe.component.yaml`. Replace its content:

```yaml
name: recipe
description: "A recipe with its time and its steps."
form: container
params:
  title: { type: string, required: true }
  time: { type: string, required: false, default: "" }
  accent: { type: color, required: false, default: accent }
slots:
  children: true
emits: |
  \par\medskip
  {\noindent\color{{{accent}}}\rule{\linewidth}{1pt}\par}
  \noindent{\large\bfseries {{title}}}\hfill {{time}}\par\smallskip
  \noindent\ignorespaces
  {{children}}
  \par\medskip
example: |
  :::recipe{title="Porridge" time="10 minutes"}
  1. Boil the milk.
  2. Stir in the oats.
  :::
```

`params` are the options, and `emits` is the LaTeX code. druckform puts the values in place of the words in double braces.

## Preview it

Render the component on its own. druckform uses the `example` from the file:

```bash
druck preview-component --template base --name recipe --out recipe.pdf
```

`--params` and `--children` try other values:

```bash
druck preview-component --template base --name recipe --out recipe.pdf \
  --params '{"title": "Tea", "accent": "danger"}' --children '**Steep** for 3 minutes.'
```

With `--watch` the command keeps running and renders again each time you save the file. Stop it with Ctrl-C.

## Use it in a document

The component works in every document of the project. Save this as `recipes.md`:

```markdown
# Breakfast recipes

:::recipe{title="Porridge" time="10 minutes"}
For two people:

1. Boil 400 ml of milk.
2. Stir in 80 g of oats and simmer for five minutes.
3. Serve with apple & cinnamon.
:::

:::recipe{title="Iced coffee" accent=warning}
Pour a double espresso over ice and fill up with cold milk.
:::
```

```bash
druck lint recipes.md
druck render recipes.md
```

## The component file

| Key | Required | Content |
|---|---|---|
| `name` | yes | the name that documents use |
| `description` | yes | a sentence for the list of components |
| `params` | yes | the options. Write `params: {}` if there are none. |
| `emits` | yes | the LaTeX code |
| `form` | no | `container` for `:::recipe`, `leaf` for `::recipe` on a single line, `inline` for `:recipe[...]` in a sentence. Without it, `container`. In a template, `part` makes [a part of the page layout](../design/page-layout.md#parts-that-other-templates-can-change). |
| `slots` | no | `children: true` if the component has content of its own |
| `preamble` | no | LaTeX code for the start of the document |
| `ref` | no | makes the component [a target for `:ref`](#refer-to-a-component) |
| `requiredTokens` | no | a list of the colours that `emits` or `preamble` uses by name |
| `example` | no | how to write the component, for the preview and for `druck components` |

Each option has a `type`:

| Type | What the document writes | What druckform puts into the LaTeX |
|---|---|---|
| `string` | any text | the text. Characters such as `&` and `%` are made safe. |
| `color` | the name of a colour in the [style](../reference/style.md#colours) | the name of the colour in LaTeX, such as `druckAccent`, for `\color{...}` and `\textcolor{...}` |
| `token` | the same | a command that switches to the colour, such as `\druckAccent` |

An option with `required: true` must be in the document. Give every other option a `default`, even an empty one. Without it, the name of the option prints when the document leaves it out.

## What you can write in emits

| Written | Replaced by |
|---|---|
| `{{title}}` | the value of the option `title` |
| `{{children}}` | the content between `:::recipe` and `:::`, or in the square brackets of an `inline` component |
| `{{fm.author}}` | the key `author` from the start of the document. If the document doesn't have the key, `fm.author` prints. |
| `{{label}}` | the label for `:ref` |

LaTeX uses braces too. In `{{{accent}}}`, the outer pair belongs to LaTeX.

Commands that you define yourself go into `preamble`, and so does `\usepackage`. druckform writes them once at the start of the document, however often the component appears.

## Refer to a component

This component numbers its steps, and the text can refer to them. Save it as `components/step.component.yaml`:

```yaml
name: step
description: "A numbered step that other steps can refer to."
ref: step
params:
  id: { type: string, required: true }
slots:
  children: true
preamble: |
  \newcounter{cafestep}
emits: |
  \par\medskip\noindent\refstepcounter{cafestep}\label{{{label}}}%
  \textbf{Step \thecafestep.}\enspace\ignorespaces
  {{children}}
  \par
example: |
  :::step{id=grind}
  Grind 18 g of beans.
  :::
```

```markdown
:::step{id=grind}
Grind 18 g of beans.
:::

:::step{id=brew}
Brew within a minute of step :ref[grind]{kind=step}.
:::
```

`ref` names the kind of reference, `{{label}}` the place it points to. The option has to be called `id`. Choose a name that isn't taken: `fig`, `tab` and `section` belong to druckform.

## Find mistakes

`druck doctor --template base` checks the components of the project without rendering. Here the LaTeX code uses `{{titel}}`, which isn't an option:

```
[error] recipe: emits references unknown slot '{{titel}}' (no matching param/children/fm.*/document slot)
```

Mistakes in the LaTeX code show up when you render:

```
✗ text (line 4): Undefined control sequence
  [error] text recipes.md:4: Undefined control sequence
  [warning] document: LaTeX ran contained: it can read only the document's images and files from ctx.asset.
Log: recipes.druck.log
```

The log has the full output of LaTeX. [Errors](../reference/errors.md#latex) explains the most common messages.

## Where to put it

| Place | Who can use it |
|---|---|
| `components` in the project | all documents of the project |
| `components` in the folder of a [template](../design/templates.md) | documents with this template |
| `components` in a [kit](../kits/create.md) | every document that uses the kit |

A component in a project needs a name that `base` doesn't have. To change a component of `base`, [redraw it in a template](override.md).

### Reserved names

These names belong to druckform, so a component can't have them: `raw`, `include`, `internal` and `draft`. `document` is the [page layout](../design/page-layout.md), and names that start with `block:` are [Markdown elements](override.md#markdown-elements).

The options `audience` and `draft` work on [every component](../reference/components.md#how-to-write-them), and a component can't declare options with these names. `druck doctor` reports it if yours does.

If the component needs a condition, a calculation or a file, write it [in TypeScript](component-code.md).
