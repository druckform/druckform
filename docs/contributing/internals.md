# How druckform works inside

Notes for people who change druckform itself. [The README in `site/`](../../site/README.md) explains how to build the website and add pages to it.

## Component syntax

The syntax follows the CommonMark proposal for generic directives, which micromark and remark-directive also implement. Keep documents free of syntax that only druckform knows, so that other tools with directive support can read them.

- An inline directive starts only when a letter follows the colon directly and `[content]` or `{attributes}` follows the name directly. The name matches `[A-Za-z][\w-]*`. That is why `10:30` and `localhost:8080` stay text.
- In `{...}`, the last `#id` wins and `.class` tokens are joined with a space. A key without a value is the string `"true"`.
- `:::raw{format=html}` is reserved. It prints nothing.

## Order of work

- `::include` is resolved before the profile is applied. A missing file or a cycle is therefore an error in every profile, and `druck lint` also checks hidden content.
- Hidden content is removed before diagrams and LaTeX, so it leaves no trace in the PDF or its table of contents.
- The engine removes `audience` and `draft` from the options before a component sees them.

## LaTeX

- `lang` loads babel with `shorthands=off`, so that characters such as `"` and `<` print as typed. Spanish uses `es-tabla` for "Tabla" instead of "Cuadro".
- The PDF properties are set before the template's preamble, so a template can override them with its own `\hypersetup`.
- Tables use `xltabular`. In a box, and on the first line of a list item, they use a form that doesn't break across pages.

The generated file has this order: `\documentclass`, the packages of the engine, `\hypersetup` with the PDF properties, then the output of the `document` component, which places the style, the code macros, the component preambles and the body. Equal component preambles are written once. The `document` component can't leave out the engine's packages.

- A style colour `accent` becomes the colour `druckAccent` and the command `\druckAccent`, which switches to it. A spacing value becomes a length.
- `\druckSectionBarrier` runs before every level 1 heading and keeps figures in their section.
- In Docker, Tectonic runs under Landlock. It can read only the images of the document, the files and folders that `ctx.asset` returned, and the system's fonts and packages.

- The preamble of `todo` defines `\druckTodoBox`, and the layout of `base` defines `\druckWatermarkMark` for the watermark.

## Testing components

Tests in this repository render a single component with the helper `packages/druckform/tests/helpers/render-component.ts`. It isn't part of the npm package. `druck components --json` prints the version of the component interface as `contractVersion`.

The examples in `docs/reference/components.md` have to match the `example` of each component. `tests/integration/examples-gallery-drift.test.ts` compares them.

## Templates and kits

- Components are merged in this order: `base`, the kits in the order of `use`, the project's components, then the other templates of the `extends` chain.
- An alias (`extends: base.callout`) is resolved after this merge, so it follows a template that redraws its target. The target must be declared earlier in the same file or come from a parent.
- If two kits set the same token, the first one in `use` wins, with a warning.
- Only the `use` of the main document counts.
- `druck doctor` reports only override problems that it can prove. It doesn't compare regular expressions or checks written as code.

## Installed kits

Everything is in `~/.druckform`, or in the folder that `DRUCKFORM_HOME` names:

| Path | Content |
|---|---|
| `kits.yaml`, `kits.lock` | the user's own kit list and its lock file |
| `kits/` | unpacked kits |
| `tarballs/<checksum>.tgz` | a copy of every `.tgz` kit, used when the original file is gone |
| `lockfiles.yaml` | the lock files seen so far, which `druck kit prune` checks |
| `approvals.yaml` | approved permissions, by project path and by kit name and origin |

- A `.tgz` with a known checksum isn't installed again, whatever its path. That is why an unchanged company plugin asks for no approval after an update.
- A symlink inside a kit may not point outside the kit. `druck kit check`, `add` and `install` refuse such a kit, and a kit in a folder is checked again at every load. Links in `node_modules/.bin` are skipped.
- `druck kit install` refuses a git tag that points to another commit than the lock file. It follows a branch.
- Of a project's `.npmrc`, druckform reads only the registry addresses. Logins come from the user's own `.npmrc`.
- For kits that list LaTeX packages, `druck kit add`, `install` and `update` build the local Docker image `druckform-latex:<hash>` and fill the local Tectonic cache.
- `druck kit pack` ignores `.npmignore` and `.gitignore`. It needs a `files` list without negated entries and refuses dependencies that are linked from outside the kit.
