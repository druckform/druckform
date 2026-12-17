# Kits step 2: projects and short `render`

**Date:** 2026-12-17
**Status:** Draft. Decisions 1 to 3 are open.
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

**In:** `druckform.yaml`, project `templates/` and `components/`, kits from local folders, approval of
project code, the short forms of `render` and `lint`, Docker support for all of it.

**Out:** downloads, lockfile, permissions, the restricted process and user-wide kits (step 3), LaTeX
containment (its own step before 3), removing `DRUCKFORM_TEMPLATES_DIR` (step 4).

**Dropped: the compile cache** the overview lists for this step. Measured on macOS, `druck lint` takes
about 0.26 s in total, and `druck templates`, which loads no components, 0.19 s. A cache could save at
most about 0.07 s per run. It becomes worth another look when kits are bundled for the restricted process.

## Open decisions

1. **Project code needs a one-time approval** (section 4). The alternatives are to allow only YAML
   in projects until step 3, or to build the restricted process now.
2. **Kits from local folders are part of this step** (section 3), so kit authors can use their own kit
   before step 3. The overview has local folders in step 3, together with `druck kit add`.
3. **`--assets` defaults to the document's folder** (section 5), instead of the current folder.

The rest of this document assumes the first option of each.

## 1. `druckform.yaml`

```yaml
template: acme                    # for documents that name none
style: brand.yaml                 # same format as --style
kits:
  acme: ./kits/acme-kit           # short name: folder
```

- All keys are optional, and an empty file is valid. Unknown keys are an error that lists the known ones.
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

## 3. Kits from local folders

```yaml
kits:
  acme: ./kits/acme-kit
```

- The folder has the format of step 1. The key is a short name for this project: `use: [acme]`,
  `template: acme`, and the key in a template's `overrides`. The full name from `package.json` works too.
- A key that is the short name of an official kit, or the name of a project template, is an error.
- A folder outside the project is allowed. Symlinks inside a kit that lead outside it are an error.
- Listing a kit makes it available. Documents still activate it with `use:`.
- `druck kit list` shows project kits with their folder. A broken project kit is an error only for
  commands that need it; today one broken kit stops every command.
- In step 3 the same map also takes package references, for example `acme: "@acme/druckform-kit@1.2.0"`.

## 4. Approval of project code

TypeScript components are programs. Today they run only from a folder the user has named in an
environment variable. With projects, `druck render` would run code that happens to lie next to a
document, for example in a downloaded archive or a cloned repository.

Therefore code in a project runs only after the user has approved that project:

```
$ druck render offer.md
✗ This project contains code that has not been approved: /Users/me/offers
    components/signature.ts
    kits/acme-kit/components/seal.ts
  If you trust it, run: druck trust /Users/me/offers
```

- `druck trust [folder]` lists the code files and asks. `--yes` skips the question, for CI.
  `druck trust --remove` takes the approval back. Without a terminal and without `--yes`, it fails.
- The approval is stored per user, outside the project, for the folder's real path. It stays valid when
  files change, so authors aren't asked after every edit.
- It covers the project's templates, components and local kits. A kit folder outside the project is
  listed with its full path, and adding such a folder later needs a new approval.
- The check happens before any project code is bundled or run, in every command that loads
  components. `druck templates` and `druck kit list` only read YAML and need no approval.
- A project with only YAML needs no approval.
- The skill tells the user to run `druck trust`; Claude does not run it.
- `DRUCKFORM_TEMPLATES_DIR` needs no approval, because setting it is a decision by the user.

**What this does not cover:** LaTeX can read and write files, also from YAML components and from plain
documents. That is true today and is solved by the LaTeX containment step. The documentation says so.

In step 3 the restricted process limits what approved code can do. Whether it replaces this approval
is decided there.

## 5. Short commands

| Command | Result |
|---|---|
| `druck render offer.md` | writes `offer.pdf` next to the document |
| `druck render offer.md --out dist/offer.pdf` | as today |
| `druck lint offer.md` | as today with `--in` |

- `--in` keeps working. Naming a document both ways is an error.
- An existing PDF is replaced, as with `--out` today.
- `--assets` defaults to the document's folder.
- A missing document gives one clear error and valid JSON. Today it prints a stack trace.

## 6. Docker

- `render` and `preview-component` also mount the project folder and the kit folders outside it.
- The approval is checked on the host before the container starts. Inside, the code counts as approved.
- Paths in `druckform.yaml` work unchanged, because folders are mounted under the same path.

## Approaches considered

**Where settings live**
1. **`druckform.yaml`, searched upwards from the document** (chosen). Works for documents in
   subfolders and when the skill starts in another folder.
2. A `druckform` section in `package.json`. Most document folders have none.
3. Only frontmatter. Every document would repeat the company's settings.

**Project code**
1. **One-time approval per folder** (chosen). Small, and known from editors. It relies on the user
   looking at the list.
2. Only YAML in projects until step 3. Safest and smallest, but template authors could not move
   from `DRUCKFORM_TEMPLATES_DIR`.
3. Restricted process now. The best protection, but the largest part of step 3, and Node 22 and 24
   can't block the network.

## Compatibility

Breaking, and listed in the changeset: the default of `--assets`, and a document without a template
renders with `base` instead of failing. A `druckform.yaml` that already exists for another purpose in a
parent folder would be read and reported as invalid.

Documents outside a project otherwise give the same output as before.

## Testing

- The folder in "Intent" renders with only `druck render 2026/offer.md`, from three different current
  folders, locally and in the Docker e2e.
- Every row of the tables in sections 1, 2 and 5, and every rule in section 3.
- A project with TypeScript that has not been approved: a component that writes a file when it is loaded
  leaves no file behind, in `render`, `lint`, `doctor`, `components` and `preview-component`.
- Approval: kept after an edit, removed with `--remove`, not valid for a copy in another folder, asked
  again for a new kit folder outside the project.
- A broken project kit stops only the commands that need it.

## Documentation

A new section on projects in `docs/authoring.md`, the template and kit parts of
`docs/extending-druckform.md`, and both skills. They recommend a project instead of
`DRUCKFORM_TEMPLATES_DIR`, and the short `render`.

## Left to the implementer

Module layout, where the approval is stored on each system, and the wording of messages not given here.
