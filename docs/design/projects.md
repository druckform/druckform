---
title: Projects
description: Keep documents in a folder that gives all of them the same template, style and kits.
---

A project is a folder with a file named `druckform.yaml`. All documents in it, also in folders below, share a template, a style, components and kits.

```
offers/
  druckform.yaml
  brand.yaml
  components/signature.component.yaml
  2027/spring-fair.md
```

`druckform.yaml`:

```yaml
template: base
style: brand.yaml
```

`brand.yaml` is a [style file](styles.md):

```yaml
tokens:
  colors:
    accent: "#00695C"
```

`components/signature.component.yaml` adds a component to all documents of the project. The part below `emits` is LaTeX:

```yaml
name: signature
description: "A line to sign on."
form: leaf
params:
  name: { type: string, required: true }
emits: |
  \par\vspace{2cm}\noindent\rule{6cm}{0.4pt}\par
  \noindent {{name}}\par
example: |
  ::signature{name="Ada Example"}
```

`2027/spring-fair.md` needs no settings of its own:

```markdown
# Offer

:::note{title="What we bring"}
A coffee cart and two people.
:::

::signature{name="Ada Example"}
```

Check and render it:

```bash
druck lint 2027/spring-fair.md
druck render 2027/spring-fair.md
```

Both commands print the project they use, for example `project: /home/ada/offers/druckform.yaml`. The PDF goes next to the document. `--out` writes it to another place and creates missing folders:

```bash
druck render 2027/spring-fair.md --out sent/spring-fair.pdf
```

## What goes into druckform.yaml

All keys are optional. An empty file is enough to make a folder a project.

| Key | Content |
|---|---|
| `template` | the template for documents that name none |
| `style` | a style file. The path starts at the folder of `druckform.yaml`. |
| `kits` | the kits of the project. [`druck kit add`](../kits/use.md) writes them. |
| `permissions` | [what program code](../extend/permissions.md) in the project's own components and templates may do, such as use the network |

The folders `templates` and `components` next to `druckform.yaml` hold your own [templates](templates.md) and [components](../extend/first-component.md).

## Which settings win

| Setting | Strongest first |
|---|---|
| Template | `--template`, the document's frontmatter, `druckform.yaml`, `base` |
| Style | `--style`, `druckform.yaml`, the template, the kits |

A document has one template. Styles are combined: a stronger one replaces only the values it sets. The settings for [Mermaid](../reference/style.md#diagrams) are replaced as a whole.

## Which project counts

druckform looks for `druckform.yaml` in the folder of the document, then in the folders above it. The nearest one counts. You can therefore start `lint` and `render` from any folder.

Commands without a document, such as `druck templates` and `druck kit add`, start in the current folder. Run them inside the project.

## Names of components

A component in `components` needs a new name. `druck lint` reports an error if the name belongs to `base`, to the document's template or to a kit that the document uses.

To change a component of `base` instead, [redraw it in a template](templates.md#redraw-a-component).

## Projects from someone else

A project can contain program code, the `.ts`, `.js` and `.mjs` files. It runs when you use `druck render`, `druck preview-component`, `druck lint`, `druck doctor` or `druck components`. Look through these files before you use a project from someone you don't know.

The code can read the folders `components` and `templates`, and import code, JSON and `.txt` files from the whole project folder. It can't open other files, such as `druckform.yaml` or your documents. If it needs more, [druckform asks you](../kits/use.md#what-asks-for-your-approval). That section also says what the limits don't cover. Your approval stays valid when the code changes, so look again after an update.

LaTeX can read and write files on your computer if you typeset without Docker. Render such a project with `--engine docker`.
