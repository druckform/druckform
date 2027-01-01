# Kits: overview of decisions

**Date:** 2026-12-17
**Status:** Confirmed 2026-12-17. Each delivery step gets its own spec, plan and PR.

## Goal

druckform is a general Markdown-to-PDF generator with interchangeable templates. Designs and
components are separate, and both can be installed from outside as a **kit**.

Finished when:

- one document using the `consulting` components renders with two templates from different kits
- a non-technical user gets a PDF in their company's design through the skill, without editing a file

## Terms

| Term | Meaning |
|---|---|
| **Kit** | What you install. Contains templates, components or both. |
| **Template** | The design: page, fonts, colours, cover, headings. A document uses exactly one. |
| **Component** | A building block such as `:::finding`. |

## Using kits in a document

```yaml
---
template: "@acme/druckform-kit"          # or "@acme/druckform-kit/letter"
use: [consulting]                        # short for @druckform/consulting-kit
---
```

- `use:` activates all components of a kit. Choosing a kit's template does not activate that kit's
  components, otherwise switching templates would break the document.
- A document never triggers a download. A missing kit is an error that names the install command.
- Unknown components stay an error. The hint names the `use:` line or kit that is missing, if known.
- Short names exist only for official kits and for aliases in the project config.
- Template lookup: command line, document, project config, user-wide config, `base`.

## Rules for templates and components

- Every external template extends `base`, directly or indirectly. It can restyle core components
  but not remove them.
- A kit's components bring default values for their own style tokens. They cannot change the page,
  fonts, cover or core components.
- A template can replace how a kit component is drawn. Name and parameters stay the same, `doctor`
  checks this, and the replacement applies only while that kit is active.
- Style, weakest to strongest: component defaults, template, project config, `--style`.
- Two active kits with the same component name are an error, resolved by giving one a prefix.
- A component declares whether it can be referenced and under which type. `base` no longer knows
  about `finding`. `:ref[F-01]{kind=finding}` keeps its syntax.

## Projects and user-wide use

- A project has `druckform.yaml`, `druckform.lock`, and optional `templates/` and `components/`
  folders. Local components are active automatically.
- The user folder is a shared cache. A project must still list every kit it uses; adding a cached
  kit needs no download.
- Outside a project, the user-wide kit list applies.
- `druck render doc.md` writes `doc.pdf`.

## Kit format and sources

- `templates/`, `components/`, a `package.json` with a `druckform` section (permissions, LaTeX packages,
  supported druckform versions), and an optional `kit.yaml` with style tokens, aliases and frontmatter
  fields of the components.
- Names (convention): `@druckform/consulting-kit`, `druckform-legal-kit`, `@acme/druckform-kit`,
  npm keyword `druckform`.
- Sources: npm and git (including private ones), a `.tgz` file, a local folder. Git references name
  a tag or commit.
- Kits cannot depend on other kits.

## Commands

| Command | Purpose |
|---|---|
| `druck kit add` / `remove` | Install or remove, `-g` for user-wide. Outside a project, `add` is user-wide and says so. |
| `druck kit install` | Install exactly what the lockfile says |
| `druck kit outdated` / `update` | Show or apply updates. Never automatic. |
| `druck kit list` | Kits, their content and permissions |
| `druck kit new` / `check` / `pack` | Create, check and package a kit. `new --plugin` also creates a company plugin. |

`render`, `lint`, `doctor`, `templates`, `components`, `new template` and `new component` stay
top-level.

## Permissions

- A kit declares what its code needs: network, reading project files, writing files, starting
  programs, named environment variables. The default is nothing.
- `kit add` shows the list and asks. The approval is stored in the lockfile with the exact version.
  An update that asks for more needs a new approval.
- `kit install` shows permissions without asking again. In the skill, the user approves, not Claude.
- A project's own components run without extra permissions. More must be approved once per user.
- Kit code runs in a restricted Node process. Install scripts never run.
- Core and YAML-only kits need Node 22.13 or later. Kits with code need Node 26, the first LTS that
  can block the network. The Docker image and CI move to Node 26; CI keeps testing 22.

**Limits, stated openly:** Node's permission model does not stop deliberately malicious code. A kit
that may start programs can do anything. LaTeX produced by a kit is not covered by Node permissions
and can read and write files, also for YAML-only kits.

LaTeX is therefore contained when druckform renders in Docker (changed 2026-12-18, see
`2026-12-18-latex-containment-design.md`). A local render warns when the document uses an installed
kit. See `2026-12-17-kit-sandbox-prototype.md`.

## LaTeX packages

Kits list the LaTeX packages they need. `kit add` downloads them into a permanent cache that Docker
also uses. Tectonic can still download at render time, so a forgotten entry is a warning.

## Version compatibility

| druckform | Minor version differs | Major version differs |
|---|---|---|
| below 1.0 | error | error |
| 1.0 and later | warning | error |

Checked when adding and when rendering, against the versions the kit says it supports.

## Company plugins

A company plugin contains a dependency on the official `druckform` plugin, a short skill with the
company's rules, and the kit as a `.tgz`, so users need no npm or git login. Plugin dependencies
work in Claude Code; the desktop app and claude.ai still need checking. Where they don't work,
`--plugin` can include a copy of the druckform skill.

## Clean break

`template: consulting` and `DRUCKFORM_TEMPLATES_DIR` are removed in step 4. Both then give an error
with the exact replacement.

## Delivery

0. **Prototype** of the restricted process (done, works for component code). Had it failed, kits would have
   shipped with approval only.
1. **Kit format**, `use:`, reference types and template rules. `consulting` is converted but stays
   bundled.
2. **Project config**, local folders, short `render`. The compile cache was dropped: it would save at most
   0.07 s per run.
   Then, as its own step before 3: **LaTeX containment** in Docker.
3. **`druck kit` commands**, lockfile, permissions, user-wide kits, Docker, LaTeX cache, warning for
   installed kits in local renders.
4. **`@druckform/consulting-kit`** published separately from this repo, company plugins, old names
   removed, skills updated.

All steps are released together. Steps 2 to 4 are collected on the branch `kits`, because step 2 runs
project code without the protection that step 3 adds.

## Filled in without discussion

- The project config is searched upwards from the document, not from the current folder.
- Kit authors bundle any npm libraries they use; druckform installs no further dependencies.
- A kit can list several supported druckform versions. Otherwise every 0.x release would break every
  kit until it is republished.
- A project's own code components also run on Node 22 and 24, with the network not blocked there.
- Bundled components are trusted and run as today.

## Not included

Marketplace or search, signing, kits depending on kits, loading single components by URL, a second
output engine.
