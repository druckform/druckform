---
title: Create a kit
description: Put your templates and components into a package and share it with others.
---

With a kit you can use your templates and components in all your projects and share them with others. This page makes one with a template and two components.

## Create the folder

```bash
druck kit new @corner-cafe/menu-kit
cd menu-kit
```

The name follows the rules for npm packages. The command creates these files:

| File | Content |
|---|---|
| `package.json` | name, version and the druckform versions the kit works with |
| `kit.yaml` | colours, keys for the frontmatter and variants of components |
| `templates/menu/template.yaml` | a [template](../design/templates.md) |
| `components/menu-box.ts` | a sample component in TypeScript |
| `example.md` | a document that uses the kit |
| `README.md` | notes for users of the kit |

Delete `components/menu-box.ts`. Components in YAML are easier to write, and they work with every supported version of Node, while kits with code [need Node 26](use.md#kits-with-code-need-node-26) for some commands. The generated `README.md` describes `menu-box`. Describe your own components there instead, because `druck kit pack` includes this file.

## Fill it

`components/dish.component.yaml` is a dish with a price and a number. The parts below `preamble` and `emits` are LaTeX, and [Your first component](../extend/first-component.md) explains them:

```yaml
name: dish
description: "A dish with its price."
ref: dish
params:
  id: { type: string, required: true }
  name: { type: string, required: true }
  price: { type: string, required: true }
  color: { type: color, required: false, default: dishName }
slots:
  children: true
preamble: |
  \newcounter{menudish}
emits: |
  \par\medskip\refstepcounter{menudish}\label{{{label}}}%
  \noindent\textcolor{{{color}}}{\textbf{\themenudish\enspace {{name}}}}\hfill {{price}}\par
  \noindent\ignorespaces
  {{children}}
  \par
example: |
  :::dish{id=porridge name="Porridge" price="4.50"}
  With apple and cinnamon.
  :::
```

`ref: dish` and `{{label}}` make it possible to refer to a dish with `:ref[porridge]{kind=dish}`.

`kit.yaml` sets the colour `dishName` and adds a callout with a fixed title. Components in the folder `components` don't have to be listed:

```yaml
tokens:
  colors:
    dishName: "#00695C"
components:
  allergens:
    extends: base.callout
    defaults: { variant: danger, title: Allergens }
    description: "Lists the allergens of a dish."
    example: |
      :::allergens
      Milk, nuts
      :::
```

`templates/menu/template.yaml`:

```yaml
name: menu
description: "Menus of the corner café."
extends: base
style:
  tokens:
    fonts:
      main: "Noto Serif"
```

`example.md`:

```markdown
---
title: Breakfast
template: "@corner-cafe/menu-kit"
use: ["@corner-cafe/menu-kit"]
---

:::dish{id=porridge name="Porridge" price="4.50"}
With apple and cinnamon.
:::

:::allergens
Milk. See dish :ref[porridge]{kind=dish}.
:::
```

## Check it

```bash
druck kit check
```

This checks the files and renders `example.md`, so use every component of the kit in it. If it finds no problem, it prints:

```
✓ example.md rendered.
✓ The kit passes the checks.
```

On a Mac with Docker, the command stops with "listed in ... but not installed". Name another folder for temporary files:

```bash
TMPDIR=/private/tmp druck kit check
```

To see the PDF, use the kit in a project. Go to the project's folder and add the kit's folder:

```bash
druck kit add ../menu-kit
```

Documents can use the kit only inside this project, so copy the example into it and render the copy:

```bash
cp ../menu-kit/example.md menu.md
druck render menu.md
```

The PDF is `menu.pdf`. Changes to the kit have an effect at the next render.

## Share it

Pack the kit into one file:

```bash
druck kit pack
```

This writes `menu-kit-0.1.0.tgz`. You can pass the kit on in three ways:

| Way | What you do | What others run |
|---|---|---|
| File | send them the `.tgz` file | `druck kit add ./menu-kit-0.1.0.tgz` |
| npm | `npm publish menu-kit-0.1.0.tgz` | `druck kit add @corner-cafe/menu-kit` |
| git | push the folder as a repository of its own, with a tag such as `v0.1.0` | `druck kit add git+https://git.example.com/menu-kit.git#v0.1.0` |

To publish a kit with an `@` name for everyone, add `--access public` to `npm publish`.

For colleagues who work with Claude, you can put the kit into a [plugin](company-plugins.md).

### New versions

Raise `version` in `package.json`, then check, pack and share the kit again.

`druckform.versions` in `package.json` lists the druckform versions you have tested:

```json
{
  "druckform": { "versions": ["0.8"] }
}
```

druckform refuses a kit that doesn't list its own version. When a new version of druckform comes out, run `druck kit check` with it and add the number, for example `["0.8", "0.9"]`.

## Move a template into a kit

Move the template's folder from `templates` in your project to `templates` in the kit. Documents then use the name of the kit: `template: "@corner-cafe/menu-kit"`.

With several templates in a kit, documents add the folder's name: `"@corner-cafe/menu-kit/letter"`. The template in a folder named `default` keeps the short form.

A project can adapt a kit's template. Its own template names it under `extends`:

```yaml
name: bistro
description: "Menus of the bistro."
extends: "@corner-cafe/menu-kit"
style:
  tokens:
    colors:
      dishName: "#8E24AA"
```

## Rules for components in kits

- Choose names that `base` doesn't have. A kit can't change the components of `base`. Only a template can.
- `kit.yaml` can add colours and spacing with new names, such as the colour `dishName`. To change a colour of `base`, such as `accent`, `warning` or `danger`, use a template. Fonts and margins belong there too.
- Begin the names of LaTeX commands, counters and environments with the name of the kit, such as `menudish`. Two kits that define the same LaTeX name can't be used together.
- Don't change margins, fonts or headers in a `preamble`. It runs in every document that uses the kit, even if the component doesn't appear.

## LaTeX packages

If a component loads a LaTeX package with `\usepackage`, list the package in `package.json`:

```json
{
  "druckform": { "versions": ["0.8"], "latex": ["lipsum"] }
}
```

`druck kit add` then downloads the package in advance. Otherwise every render with Docker downloads it again. `druck kit check` warns about packages that you forgot.

## Kits with code

[Components in TypeScript](../extend/component-code.md) can import npm packages. If they need more than the files of the kit, they have to [ask for permission](../extend/permissions.md). List them under `dependencies`, run `npm install`, and then `druck kit pack`, which puts them into the file. Publish that file instead of the folder. For a git kit, commit the folder `node_modules` with the packages it needs.

Code can read the files of the kit. It can't write files, start programs, use the network or read environment variables ([all limits](use.md#what-asks-for-your-approval)). If it needs more, ask for it in `package.json`:

```json
{
  "druckform": { "versions": ["0.8"], "permissions": { "network": true } }
}
```

Everyone who uses the kit then has to [approve these rights](use.md#what-asks-for-your-approval).
