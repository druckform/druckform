# Kits step 1: kit format, `use:` and reference types

**Date:** 2026-12-17
**Status:** Approved 2026-12-17
**Builds on:** `2026-12-17-kits-overview.md`

## Intent

Today a document that uses `:::finding` works only with the `consulting` template. After this step the
`consulting` components are a kit, and any template can be combined with it:

```yaml
---
template: report
use: [consulting]
---
```

## Scope

**In:** the kit format, `use:` with prefixes, template rules, template overrides for kit components,
reference types declared by components, `consulting` as a bundled kit, a read-only `druck kit list`,
and the lint, doctor and CLI changes these need.

**Out (later steps):** kits from outside druckform, `druckform.yaml`, permissions, the restricted
process, version checks. Until step 3 the only kits are the bundled ones. Tests use fixture kits to
cover kits with templates.

## 1. Kit format

```
consulting/
  package.json          name, version, description
  kit.yaml              optional
  components/           auto-discovered, as in templates today
  templates/<name>/     optional, each with a template.yaml
```

`kit.yaml` holds what describes components rather than the package:

```yaml
tokens:
  colors: { severityHigh: "#B00020" }     # colors and spacing only
frontmatter: {}                           # same form as in template.yaml
components: {}                            # same form: source, extends, defaults, description, example
```

- Bundled kits live in `packages/druckform/kits/`. They ship in the npm package (`files`) and in the
  Docker image.
- The official short name `x` means `@druckform/x-kit`.
- A kit cannot define `document`, `block:*`, reserved directives or any component name of `base`. It
  cannot declare tokens or frontmatter fields that `base` has. `kit.yaml` with other style settings is
  an error. This keeps the design with the template.
- `extends` in `kit.yaml` can alias the kit's own components and those of `base`.
- Raw LaTeX in a component can still affect the whole document. That cannot be prevented; it is
  documented as not allowed.

## 2. `use:`

```yaml
use:
  - consulting
  - { kit: "@acme/druckform-kit", prefix: acme }   # :::acme-finding
```

- A single string is accepted too. Only the root document counts, as for all frontmatter.
- `--use <kit>` (repeatable) exists on `components`, `doctor` and `preview-component`, which have no
  document. `render` and `lint` read the document.
- A prefix applies to every component of that kit, including nested ones, and to its reference types.
- The same kit twice is ignored, unless the prefixes differ, which is an error.
- `template: "@acme/druckform-kit"` selects the kit's only template or the one named `default`.
  `"@acme/druckform-kit/letter"` selects another. Neither activates the kit's components.

## 3. Resolution

Order: `base`, then kits in `use:` order, then the rest of the template chain.

| Situation | Result |
|---|---|
| Two kits with the same component name or reference type | Error naming both kits and the prefix syntax |
| A template's own component has the name of an active kit component | Error, with a hint to `overrides` |
| Two kits give one token different defaults | Warning, the first kit in `use:` wins |
| Template or `--style` sets a kit's token | Template or style wins |
| Kit not available | Error naming the kit |

**Overrides.** A template can redraw a kit's component:

```yaml
overrides:
  "@druckform/consulting-kit":
    finding: { source: components/finding.ts }     # or only defaults
```

- It has no effect unless that kit is active, and it works with any prefix.
- Files named in `overrides` are not auto-discovered as the template's own components.
- The override inherits the kit component's reference type.
- `doctor` reports an error if the override has another form, lacks a parameter or an allowed value,
  or requires a parameter that was optional. The same check applies to overrides of `base`
  components. If the kit is not available, doctor warns that it could not check.

## 4. Template rules

- Every template extends `base`, directly or indirectly. `druck new template` without `--extends`
  writes `extends: base`.
- `<name>: null` on a component of `base` is an error. Removing other inherited components stays
  possible.
- A user template cannot be named `base`.

## 5. Reference types

Today `base`'s `ref` has a fixed list that contains `finding`. Instead, a component declares its type:

| | Declares | Writes its label with |
|---|---|---|
| TypeScript | `meta.ref: "finding"` | `ctx.label(params.id)` |
| YAML | `ref: finding` | `{{label}}`, built from the parameter `id` |

- `ctx.label(id)` returns `<type>:<sanitized id>`, including a prefix. It throws in a component without
  `meta.ref`.
- `ctx.refTypes` lists the types active in the render. `ref` accepts those plus `section`.
- `figure` declares `fig`, `block:table` declares `tab`. `:ref[...]` without `kind` still means `fig`.
- An unknown type is an error in render and in lint, listing the types that exist.
- `druck components --json` shows each component's reference type and kit.
- `COMPONENT_CONTRACT_VERSION` becomes `"3"`, because code that builds its own `RenderCtx` needs the
  two new fields.

## 6. Fixes this depends on

Confirmed on main:

- **Inline components and `block:*` elements get the wrong folder.** `ctx.templateDir` and `ctx.asset` point to the template of
  the `document` shell. An inline kit component could not find its own files. Each gets its own
  context, as `:::` components already do.
- **Lint misses unknown inline components.** `:nope[x]` passes lint and then fails to render. Lint
  reports unknown inline components and invalid parameters, as it does for blocks.

- **Component order varies between runs**, and with it the order of LaTeX preambles. It becomes the merge
  order, so that output is reproducible.

## 7. Unknown components

The error names the kit if an available one provides the component:

> Unknown component 'finding'. It is part of @druckform/consulting-kit: add `use: [consulting]`.

If the kit is active under a prefix, the hint shows the prefixed name.

## 8. `consulting`

- The seven components and four colours move to `kits/consulting/` unchanged, except that `finding`
  uses `ctx.label`.
- `template: consulting` keeps working until step 4: the bundled template stays as `base` plus an
  internal entry that activates the kit, with a warning that shows the replacement. This entry is
  ignored in all other templates.
- A custom template that extends `consulting` keeps working, but replacing `finding` there now needs
  `overrides`.

## 9. `druck kit list`

Lists available kits with name, short name, description, components and templates, also as `--json`.
The skill uses it to find kits.

## Approaches considered

1. **Kits as a layer between `base` and the template** (chosen). Reuses today's merging, and the
   template keeps the last word on looks.
2. **Templates with several parents.** Less new code, but the result depends on parent order, and kits
   could change the design.
3. **Kit components outside template resolution.** Cleanest separation, but aliases, defaults and
   token checks would exist twice.

For metadata, one `package.json` without `kit.yaml` was considered. Multi-line examples and token
lists are hard to write in JSON, and a separate file also suits authors who don't use npm.

## Compatibility

Breaking, and listed in the changeset: templates without `extends: base`, removing `base` components,
a user template named `base`, and replacing `finding` in a template that extends `consulting`.
LaTeX output of existing documents does not change.

## Testing

- The existing consulting fixture gives identical LaTeX with `template: consulting` and with
  `template: base` plus `use: [consulting]`.
- One document with `use: [consulting]` renders to PDF with templates from two fixture kits, one of
  which overrides `finding`. `:ref` and `::findings-summary` resolve in both.
- Two fixture kits that both define `finding`: error without a prefix. With one, both components and
  both reference types work in one document.
- Every row of the table in section 3, every rule in section 4, and the fixes in section 6.
- An override missing a parameter fails `doctor`.
- The bundled-token, LaTeX prewarm and examples-gallery tests also cover bundled kits.
- The Docker e2e renders the consulting document through `use:`.

## Documentation

`docs/authoring.md`, `docs/extending-druckform.md`, the examples gallery and both skills. The skills
recommend `use:` and no longer mention `template: consulting`.

## Left to the implementer

Module layout, wording of messages not given here, and how the override check compares parameters.
