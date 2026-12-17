---
"@druckform/core": minor
---

Projects: a folder with a `druckform.yaml` sets the template and the style for the
documents in it, and holds your own templates and components:

```yaml
template: acme       # for documents that name none
style: brand.yaml    # relative to druckform.yaml
```

- Templates go into `templates/<name>/`. They no longer need `DRUCKFORM_TEMPLATES_DIR`,
  which still works. For equal names the project wins.
- Components in `components/` work in every document of the project, with any template and
  without `use:`.
- `druck lint` and `druck render` look for `druckform.yaml` in the document's folder and
  above it, print `project: <path>` and have it as `project` in their JSON. Commands
  without a document start in the current folder.
- `druck new template` writes to the project's `templates/`. `druck new component` needs no
  `--template` in a project and then writes to its `components/`.
- All of this also works when the render runs in Docker.

TypeScript components of a project run when a document in it is linted or rendered. Check a
folder from someone else before you use it.

Short commands: `druck render offer.md` writes `offer.pdf` next to the document, and
`druck lint offer.md` checks it. `--in` and `--out` still work, and `--out` creates missing
folders.

**Breaking changes**

- **`--assets` defaults to the document's folder** instead of the current one. Pass
  `--assets .` for the old behaviour.
- **A document without a template renders with `base`** instead of failing.
- **A `druckform.yaml` that already exists for another purpose is read**, also in a folder
  above the document. Rename it if druckform reports unknown keys.
- **`render` no longer writes `<name>.log`.** Only when LaTeX fails, the log is written, to
  `<name>.druck.log` next to where the PDF would be. The JSON has its path as `log`.

**Fixes**

- A missing document, a failed diagram, a missing diagram tool and a missing Tectonic are
  reported as normal findings, with valid JSON under `--json`. Before, they ended in a stack
  trace.
- With `--json`, console output of components goes to stderr, so it no longer mixes with the
  JSON.
- Only the PDF is written to the output folder: no `document.pdf`, `document.log` or
  `<name>.log`, which could replace files of yours. If the PDF's path is a link, the link is
  replaced and the file behind it stays as it is.
- An `--out` that leads to the document, also through a link, or that names a folder is an
  error.
- Errors of `druck new` come without a stack trace. In a project, `druck new component`
  refuses the name of a component of `base`.
