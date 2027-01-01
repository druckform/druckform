---
title: Environment and files
description: The environment variables druckform reads, and the files and folders it uses.
---

You don't need any of these variables for normal work. If you set the same thing with an option on the command line, the option wins.

## Environment variables

| Variable | Default | Effect |
|---|---|---|
| `DRUCK_ENGINE` | `auto` | where `render`, `preview-component` and `kit check` typeset: `auto`, `local` or [`docker`](docker.md#when-docker-is-used) |
| `DRUCK_DOCKER_IMAGE` | the image of your version | another Docker image |
| `DRUCK_DOCKER_PLATFORM` | your computer's | the platform of the image, such as `linux/amd64` |
| `DRUCKFORM_HOME` | `~/.druckform` | another place for the [folder with your kits and approvals](#in-your-home-folder) |
| `PLANTUML_JAR` | `/usr/local/lib/plantuml.jar` | the PlantUML program, if you typeset without Docker |
| `PUPPETEER_EXECUTABLE_PATH` | found by Mermaid | the Chrome or Chromium that draws Mermaid diagrams, if you typeset without Docker |

For a single command, put the variable in front of it:

```bash
DRUCK_ENGINE=docker druck render menu.md
```

If `DRUCKFORM_TEMPLATES_DIR` is set, every command stops with an error. Templates belong in the folder `templates` of a [project](../design/projects.md).

druckform also uses these general variables:

| Variable | Used for |
|---|---|
| `PATH` | finding Docker, Tectonic and the other programs |
| `GIT_SSH_COMMAND`, `GIT_SSH` | kits from a git repository over SSH |
| `TECTONIC_CACHE_DIR`, `XDG_CACHE_HOME` | the folder with downloaded LaTeX packages |

The image sets `DRUCKFORM_LATEX_CONTAINMENT` itself. Don't change it.

The code of a component sees none of your variables, except those it [asks for](../extend/permissions.md#the-permissions).

## In a project

| File or folder | Content |
|---|---|
| `druckform.yaml` | the settings. It marks the folder as a [project](../design/projects.md). |
| `druckform.lock` | the exact versions of the kits. druckform writes it. Commit it with the project. |
| `templates/<name>/` | your [templates](../design/templates.md) |
| `components/` | your [components](../extend/first-component.md) |

These keys work in `druckform.yaml`. All of them are optional:

| Key | Content |
|---|---|
| `template` | the template for documents that name none |
| `style` | the path of a [style file](style.md) |
| `kits` | the [kits](../kits/use.md) with their versions |
| `permissions` | what the [code of the project](../extend/permissions.md) may do |

## Next to the PDF

`<name>.druck.log` contains the messages of LaTeX after a failed render. You can delete it.

## In your home folder

druckform keeps what it needs for all your projects in `~/.druckform`:

| File or folder | Content |
|---|---|
| `kits.yaml`, `kits.lock` | the kits you installed for yourself with `-g` |
| `kits/`, `tarballs/` | copies of installed kits |
| `lockfiles.yaml` | the projects whose kits are installed here, for `druck kit prune` |
| `approvals.yaml` | the permissions you approved |

`druck kit prune` cleans up the copies. Without `approvals.yaml`, druckform asks for every approval again.

Tectonic keeps the LaTeX packages it downloads in a folder of its own: `~/Library/Caches/Tectonic` on macOS, `~/.cache/Tectonic` on Linux.
