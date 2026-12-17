# Kits step 2: projects and short `render`

**Date:** 2026-12-17
**Status:** Draft, waiting for approval
**Builds on:** `2026-12-17-kits-overview.md`, `2026-12-17-kit-format-design.md`

## Intent

Today a custom template needs an environment variable, and every render needs several flags. After
this step a folder with a `druckform.yaml` is a project, and this is enough:

```
offers/
  druckform.yaml
  templates/acme/template.yaml
  components/signature.component.yaml
  2026/offer.md
```

```bash
druck render 2026/offer.md      # writes 2026/offer.pdf in the acme design
```

## Scope

**In:** `druckform.yaml`, project `templates/` and `components/`, the short forms of `render` and
`lint`, Docker support for all of it.

**Out:** kits from outside druckform (also from local folders), lockfile, permissions, the restricted
process and user-wide kits (step 3), LaTeX containment (its own step before 3), removing
`DRUCKFORM_TEMPLATES_DIR` (step 4).

**Dropped: the compile cache** the overview lists for this step. Measured on macOS, `druck lint` takes
about 0.26 s in total, and `druck templates`, which loads no components, 0.19 s. A cache could save at
most about 0.07 s per run. It becomes worth another look when kits are bundled for the restricted process.

## Not to be released on its own

With projects, `druck render` runs TypeScript components that happen to lie next to a document, for
example in a downloaded archive. Today such code runs only from a folder the user has named in an
environment variable.

The protection comes in step 3: project code then runs in the restricted process, and anything beyond
that needs the user's approval. All steps are released together, so this step adds no protection of
its own. **It must not be released before step 3.** Steps 2 to 4 are therefore collected on the branch
`kits`, and `main` stays releasable.

The three CI workflows that run on pull requests into `main` must also run on pull requests into `kits`.

## 1. `druckform.yaml`

```yaml
template: acme                    # for documents that name none
style: brand.yaml                 # same format as --style
```

- Both keys are optional, and an empty file is valid. Unknown keys are an error that lists the known ones.
  Step 3 adds `kits:`.
- Paths are relative to `druckform.yaml`.
- There is no project-wide `use:`. A document names the kits it needs, so it stays readable and
  portable on its own.

**Finding the project.** For `render` and `lint`, druckform looks in the document's folder and then
upwards; the nearest `druckform.yaml` wins. Commands without a document start in the current folder.
Without a `druckform.yaml`, everything works as today.

`render` and `lint` print the project they use in text mode. Their JSON gets an optional `project`
field with the path.

**Precedence**

| | Weakest to strongest |
|---|---|
| Template | `base`, project, document, `--template` |
| Style | kit defaults, template, project, `--style` |

A document without any template now uses `base`. Today that is an error.

A token set by the project's style settles a clash between two kits, as a template's token does.

## 2. Project folders

**`templates/<name>/`** works like the folder in `DRUCKFORM_TEMPLATES_DIR`. If both exist, both are
loaded and the project wins for equal names. This matters in Docker, where the image always sets the
variable.

**`components/`** holds components for all documents of the project. They are active without `use:`
and work with every template. They behave like a kit that is always active and has no prefix:

| A project component has the name of | Result |
|---|---|
| a component of `base` | Error: redraw it in a project template |
| a component of an active kit | Error: give the kit a prefix, or use `overrides` in a template |
| a component of the document's template | Error: rename one of them |

- The order is `base`, kits, project components, then the rest of the template.
- They can declare reference types, with the rules that apply between kits.
- Their style tokens get their values from the project's `style` or the template.

`druck new template` writes to the project's `templates/`. `druck new component` without `--template`
writes to the project's `components/`. Outside a project both work as today.

## 3. Short commands

| Command | Result |
|---|---|
| `druck render offer.md` | writes `offer.pdf` next to the document |
| `druck render offer.md --out dist/offer.pdf` | as today |
| `druck lint offer.md` | as today with `--in` |

- `--in` keeps working. Naming a document both ways is an error.
- An existing PDF is replaced, as with `--out` today.
- `--assets` defaults to the document's folder.
- A missing document gives one clear error and valid JSON. Today it prints a stack trace.

## 4. Docker

- `render` and `preview-component` also mount the project folder.
- Paths in `druckform.yaml` work unchanged, because folders are mounted under the same path.

## Approaches considered

**Where settings live**
1. **`druckform.yaml`, searched upwards from the document** (chosen). Works for documents in
   subfolders and when the skill starts in another folder.
2. A `druckform` section in `package.json`. Most document folders have none.
3. Only frontmatter. Every document would repeat the company's settings.

**Project code**
1. **No protection in this step, release together with step 3** (chosen). Nothing temporary is built.
2. A one-time `druck trust <folder>`. Needed only if this step were released on its own.
3. Only YAML in projects until step 3. Template authors could not move from `DRUCKFORM_TEMPLATES_DIR`.

## Compatibility

Breaking, and listed in the changeset: the default of `--assets`, and a document without a template
renders with `base` instead of failing. A `druckform.yaml` that already exists for another purpose in a
parent folder would be read and reported as invalid.

Documents outside a project otherwise give the same output as before.

## Testing

- The folder in "Intent" renders with only `druck render 2026/offer.md`, from three different current
  folders, locally and in the Docker e2e.
- Every row of the tables in sections 1 to 3.
- A `druckform.yaml` with an unknown key, a missing style file or invalid YAML gives one clear error.

## Documentation

A new section on projects in `docs/authoring.md`, the template part of
`docs/extending-druckform.md`, and both skills. They recommend a project instead of
`DRUCKFORM_TEMPLATES_DIR`, and the short `render`.

## Left to the implementer

Module layout and the wording of messages not given here.
