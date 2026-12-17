---
"@druckform/core": minor
---

Kits: a document adds components to any template with `use:` in its frontmatter. The
`consulting` components are the first kit, so findings now work with every template:

```yaml
template: report
use: [consulting]
```

- With a prefix (`use: [{ kit: consulting, prefix: audit }]`) the components are
  `:::audit-finding` and so on. This settles a clash between two kits.
- `druck kit list` shows the available kits. `druck components`, `druck doctor` and
  `druck preview-component` take `--use consulting`.
- A template redraws a kit's component, or changes its defaults, under `overrides:` in
  `template.yaml`.
- The error for an unknown component names the kit that has it.

Only kits that come with druckform can be used so far.

Reference types: a component declares what `:ref{kind=…}` calls it, with `meta.ref` and
`ctx.label(id)` in TypeScript or `ref:` and `{{label}}` in YAML. Before, the list was
fixed in `base`. An unknown `kind` is an error that lists the valid ones.
`druck components --json` shows a component's type (`ref`) and kit (`kit`).

`druck doctor` reports more than before: overrides that no longer accept everything the
original component accepts, such as a missing param or value. A template that passed may
now have findings.

`template: consulting` is deprecated. It still works and the output is the same, but it
gives a warning. `druck lint --strict` therefore fails for such documents, and for
documents whose template extends `consulting`. Use `template: base` and
`use: [consulting]` in the document instead, and let your own template extend `base`.

**Breaking changes**

- **`use` is a reserved frontmatter key.** A document that used it for something else fails
  with "Kit '…' is not available", and a template that declares a field `use` is an error.
  Rename the field in both.
- **Every template extends `base`**, directly or through another template. Add
  `extends: base` to a template without `extends`. `druck new template` now writes it.
- **Components of `base` can't be removed.** `<name>: null` on one is an error; redraw
  the component instead. Other inherited components can still be removed.
- **A user template can't be named `base`.**
- **A template that extends `consulting` can't replace, refine or remove (`null`) its
  components under `components:` or with a file in `components/`.** Move replacements and
  new defaults to `overrides: { consulting: { finding: { source: … } } }`. In the moved file,
  write the label with `ctx.label(id)` (in YAML `\label{{{label}}}`) instead of a fixed
  `\label{finding:…}`, which breaks `:ref` when the document gives the kit a prefix.
  Removing a component of a kit isn't possible.
- **`:ref{kind=x}` works only when an active component declares the type `x`**, or for
  `fig`, `tab` and `section`. Two kinds of templates need a change:
  - A component of your own with a fixed label, e.g. `\label{finding:…}`: declare the type
    with `meta.ref: "finding"` (in YAML `ref: finding`) and write the label with
    `ctx.label(id)` (in YAML `\label{{{label}}}`, built from the param `id`).
  - A `ref` component of your own with a longer `kind` list, as the guide used to advise:
    do the same for the components it refers to, then remove your `ref`.

  If your `ref` only looks different, you can keep it, but `druck doctor` rejects the old
  list: declare `kind` as `z.string().default("fig")` and throw an error when
  `ctx.refTypes` doesn't include it.
- **Component contract version 3.** `RenderCtx` has two new required fields, `label` and
  `refTypes`. Only code that builds its own `RenderCtx`, such as a component test, has to
  add them.
- **`druck render` reports unknown components like `druck lint`**: all at once, with the
  component's name as `component`, and without "at line N" in the text. The line is in
  the finding's `line` field.

**Fixes**

- Inline components and `block:*` overrides get the folder of their own template in
  `ctx.templateDir` and `ctx.asset`. Before, it was the folder of the template with the
  `document` shell.
- `druck lint` reports unknown inline components and invalid params of inline components.
  Before, only `druck render` failed on them.
- The LaTeX preambles of components always come in the same order.
- Slots of YAML components can have spaces: `{{ title }}`. Before, `druck doctor` accepted
  them, but the PDF showed the slot's name.
