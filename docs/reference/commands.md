---
title: Commands
description: All commands of druck with their options, examples and JSON output.
---

The command line tool is called `druck`. `druckform` is a second name for it.

| Command | What it does |
|---|---|
| [`druck render`](#druck-render) | makes a PDF from a document |
| [`druck lint`](#druck-lint) | checks a document without making a PDF |
| [`druck templates`](#druck-templates) | lists the templates |
| [`druck components`](#druck-components) | lists the components of a template |
| [`druck new`](#druck-new) | creates a template or a component |
| [`druck doctor`](#druck-doctor) | checks a template and its components |
| [`druck preview-component`](#druck-preview-component) | makes a PDF of a single component |
| [`druck approve`](#druck-approve) | approves the permissions of a project and its kits |
| [`druck kit`](#druck-kit) | installs, updates, creates and packs kits |

Every command also takes these options:

| Option | Effect |
|---|---|
| `--help` | shows the options of the command |
| `--version` | shows the version of druckform |
| `--engine local`, `docker` or `auto` | where [`render`, `preview-component` and `kit check`](docker.md#when-docker-is-used) typeset. For `kit check`, set the variable `DRUCK_ENGINE` instead. The other commands don't typeset. |

Commands end with the exit code 0 if all went well, and with another number if something failed.

## druck render

Makes a PDF from a document.

```bash
druck render offer.md --style brand.yaml --out sent/offer.pdf
```

| Option | Default | Meaning |
|---|---|---|
| `<document>` or `--in <file>` | | the Markdown file. Required. |
| `--out <file>` | name of the document with `.pdf` | the PDF. Missing folders are created, and an existing file is replaced. |
| `-t`, `--template <name>` | the document's, else the project's, else `base` | the [template](../design/templates.md) |
| `--style <file>` | none | a [style file](style.md) that takes priority over the project's and the template's |
| `--assets <folder>` | the folder of the document | the folder that paths of images start from |
| `--profile client` or `internal` | `profile` in the document, else `client` | which [version](../write/profiles.md) to print |
| `--include-drafts` | `drafts` in the document, else off | prints drafts too |
| `--json` | off | prints [JSON](#json-output) |

If LaTeX stops with an error, its messages are in a file next to the PDF, for example `offer.druck.log`.

Open todos and problems with links are warnings here. `druck render` still makes the PDF.

## druck lint

Checks a document without typesetting it.

```bash
druck lint offer.md --strict
```

| Option | Default | Meaning |
|---|---|---|
| `<document>` or `--in <file>` | | the Markdown file. Required. |
| `-t`, `--template`, `--style` | as for `render` | |
| `--profile`, `--include-drafts` | as for `render` | |
| `--strict` | off | fails on warnings too |
| `--allow-todos` | off | accepts open [todos](../write/profiles.md#todos) in the client version |
| `--json` | off | prints [JSON](#json-output) |

Each line names the kind of problem, the part of the document and the place:

```
[warning] link offer.md:5: unknown anchor: #prices
```

[Errors](errors.md) explains the messages. Errors give the exit code 1. Warnings do so only with `--strict`.

## druck templates

Lists the templates you can use here: those of druckform, of the project and of its kits.

```bash
druck templates
```

```
  base [bundled]
  examples (extends: base) [bundled]
  report (extends: base) [bundled]
  cafe (extends: base) [user]
```

`user` marks the templates of the project, `kit` those of a kit. `--json` adds the descriptions.

## druck components

Lists the components of a template, with the form of each: `container` for `:::note`, `leaf` for `::pagebreak`, `inline` for `:badge[...]`. `part` marks a [part of the page layout](../design/page-layout.md#parts-that-other-templates-can-change), which a document can't write.

```bash
druck components --template base --use consulting
```

| Option | Meaning |
|---|---|
| `-t`, `--template <name>` | the template. Required. |
| `--use <kits>` | adds the components of these kits. Separate several with commas. |
| `--json` | prints [JSON](#json-output) with all options and an example for each component |

In a project, the list includes the project's own components.

## druck new

Creates a file to start from. Both forms work in a [project](../design/projects.md).

```bash
druck new template --name cafe
druck new component --name recipe --format yaml --accepts-children
```

`druck new template` writes `templates/<name>/template.yaml`:

| Option | Default | Meaning |
|---|---|---|
| `--name <name>` | | the name. Required. |
| `--extends <template>` | `base` | the template it builds on |
| `--json` | off | prints the files it created |

`druck new component` writes a file into the folder `components`:

| Option | Default | Meaning |
|---|---|---|
| `--name <name>` | | the name. Required. |
| `--template <name>` | none | puts the component into this template instead of the project |
| `--format ts` or `yaml` | `ts` | the language of the component |
| `--accepts-children` | off | for a component with content of its own |
| `--json` | off | prints the files it created |

In the folder of a kit, `druck new component` works with `--template`. [Your first component](../extend/first-component.md) goes on from there.

## druck doctor

Checks a template, its components and its changes to other components. It needs no document.

```bash
druck doctor --template cafe
```

| Option | Meaning |
|---|---|
| `-t`, `--template <name>` | the template. Required. |
| `--use <kits>` | checks it together with these kits. Separate several with commas. |
| `--json` | prints [JSON](#json-output) |

It finds:

- files and settings of components that are wrong or incomplete
- words in double braces that stand for nothing
- colours and lengths that a component in TypeScript uses by name and doesn't list in `requiredTokens`. `druck lint` checks whether the style has them.
- options that get into LaTeX without being made safe
- names and options that druckform keeps for itself
- changed components that [accept less than the original](../extend/override.md#redraw-a-component)
- a page layout without the text of the document, or with `geometry` loaded a second time
- a page layout that uses a [part](../design/page-layout.md#parts-that-other-templates-can-change) the template doesn't have
- a part that this template adds or redraws and the page layout doesn't place

To check the page layout, `doctor` renders it with the default values of the template and a sample text for each required key. If the layout rejects the sample text, for example because it expects a date, `doctor` uses only the default values. If a layout places a part only under a condition that these values don't meet, `doctor` reports the part although it can appear in a document.

In a project, it also checks the project's components and style. Every finding gives the exit code 1, except for these notes: permissions that aren't approved, a kit of the user's own list that isn't installed, and a missing image with LaTeX packages.

## druck preview-component

Makes a PDF of one component, without a document.

```bash
druck preview-component --template base --name note --out note.pdf \
  --params '{"title": "Opening hours"}' --children 'We open at **8:00**.'
```

| Option | Meaning |
|---|---|
| `-t`, `--template <name>` | the template. Required. |
| `--name <component>` | the component. Required. |
| `--out <file>` | the PDF. Required. |
| `--params <json>` | the options of the component as a JSON object. Values can't contain a quotation mark (`"`). |
| `--children <text>` | the content, as Markdown |
| `--use <kits>` | kits that the component needs. Separate several with commas. |
| `--style <file>` | a style file |
| `--watch` | keeps running and renders again when a file of the template, the project or the style changes |
| `--json` | prints [JSON](#json-output) |

Without `--params` and `--children` it prints the example of the component. Components that Markdown uses, such as `block:table`, and the page layout `document` with its parts can't be previewed. Render a document instead.

## druck approve

Shows what the code of a project and of its kits wants to do, and asks you to allow it. [What asks for your approval](../kits/use.md#what-asks-for-your-approval) explains when you need it.

```bash
druck approve
```

| Option | Meaning |
|---|---|
| `--dir <folder>` | a folder in the project. Default: the current folder. |

It works only in a terminal and has no option to answer in advance. Outside a project it asks for the kits that you installed for yourself with `-g`.

## druck kit

Works with [kits](../kits/use.md). The commands `add`, `install`, `update`, `outdated` and `remove` change the project you are in. With `-g` or `--global`, and outside a project, they change your own list, which applies to documents outside of projects.

### druck kit add

```bash
druck kit add @druckform/consulting-kit
```

| Written | Source |
|---|---|
| `@corner-cafe/menu-kit` | the newest version on npm |
| `@corner-cafe/menu-kit@^1.2.0` | npm, with a range of versions |
| `git+https://git.example.com/menu-kit.git#v0.1.0` | a git repository and a tag, a branch or a full commit |
| `./menu-kit-0.1.0.tgz` | a packed file |
| `../menu-kit` | a folder, used in place |
| `user:menu-kit` | a kit from your own list |

`--alias menu` gives the kit a short name for `use` and `template`.

### druck kit install

Installs the kits of the project, for example after you cloned it, in the versions of the file `druckform.lock`.

```bash
druck kit install
```

### druck kit outdated

Shows which kits have newer versions. `--json` prints a list with `name`, `source`, `locked`, `wanted` and `latest`.

```bash
druck kit outdated
```

### druck kit update

Moves all kits, or the one you name, to the [newest version in their range](../kits/use.md#update-and-remove).

```bash
druck kit update @druckform/consulting-kit
```

### druck kit remove

Takes a kit out of the project. The copy on your computer stays.

```bash
druck kit remove @druckform/consulting-kit
```

### druck kit list

Shows the kits you can use here, with version, source and permissions. `--json` adds their components and templates.

```bash
druck kit list
```

### druck kit prune

Deletes copies of kits, and Docker images with their LaTeX packages, that no project needs. `--dry-run` only lists them.

```bash
druck kit prune --dry-run
```

### druck kit new

[Creates a kit](../kits/create.md) in a new folder.

```bash
druck kit new @corner-cafe/menu-kit
```

| Option | Meaning |
|---|---|
| `--dir <folder>` | the folder to create. Default: the last part of the name, here `menu-kit`. |
| `--plugin` | makes a [plugin for Claude Code](../kits/company-plugins.md) with the kit in it |
| `--standalone` | with `--plugin`, puts druckform's own skill into the plugin |
| `--skill` | makes a folder with a skill for Claude and the kit in it, without a plugin |
| `--json` | prints the files it created |

### druck kit check

Checks the files of a kit and renders its `example.md`. Without a folder it checks the current one.

```bash
druck kit check menu-kit
```

`--json` prints the lists `errors` and `warnings`. Errors give the exit code 1.

### druck kit pack

Packs a kit into a `.tgz` file, including the npm packages it needs.

```bash
druck kit pack menu-kit --out menu-kit.tgz
```

| Option | Meaning |
|---|---|
| `--out <file>` | the file to write |
| `--plugin <folder>` | packs the kit of a plugin and updates the version of the plugin |
| `--skill <folder>` | writes the file as `kit.tgz` into the folder of a skill |

## JSON output

With `--json` a command prints one JSON object and nothing else on its normal output, so that scripts and Claude can read it. Messages about the engine go to the error output.

```bash
druck render offer.md --json
```

```json
{
  "schemaVersion": "1",
  "status": "ok",
  "pdf": "offer.pdf",
  "profile": {
    "name": "client",
    "source": "default",
    "includeDrafts": false,
    "draftsSource": "default"
  }
}
```

| Command | Fields |
|---|---|
| `render` | `status` (`ok` or `error`), `pdf`, `error`, `warnings`, `log`, `profile`, `project` |
| `preview-component` | `status`, `pdf`, `error`, `log` |
| `lint` | `ok`, `findings`, `profile`, `project` |
| `doctor` | `ok`, `findings` |
| `templates` | `templates`: a list with `name`, `extends`, `origin` and `description` |
| `components` | `template`, `components` |
| `kit list` | `kits`: a list with `name`, `shortName`, `description`, `components`, `templates`, `source`, `version`, `cachedAt`, `permissions` and `approved`, and `notes` |
| `new`, `kit new` | `created`: a list of files |

`schemaVersion` is part of every object except those of `new`, `kit new`, `kit check` and `kit outdated`.

- `pdf` is the path as you wrote it, or `null` if there is no PDF.
- `error` has a `summary` and a list of `findings`. The commands that list something have it too if they fail.
- `log` is the path of the LaTeX log, `project` the path of `druckform.yaml`. Both are missing if there is none.
- `profile` says which version was printed. `source` and `draftsSource` are `flag`, `frontmatter` or `default`.

A finding looks like this. `line` and `file` are missing if the problem has no place in the text:

```json
{
  "severity": "warning",
  "component": "link",
  "message": "unknown anchor: #prices",
  "file": "offer.md",
  "line": 5
}
```

Each entry of `components` has:

| Field | Content |
|---|---|
| `name`, `description`, `example` | as in the [component reference](components.md) |
| `form` | `container`, `leaf`, `inline` or `part` |
| `params` | the options as a JSON Schema |
| `defaults` | values that the template sets for options |
| `acceptsChildren` | whether the component has content of its own |
| `acceptsElement` | whether druckform gives it data, such as the cells of a table |
| `ref` | the `kind` for `:ref`, if it can be referred to |
| `kit` | the kit it comes from |
| `source` | the code of the component |
| `contractVersion` | the version of the interface for components, `4` |
