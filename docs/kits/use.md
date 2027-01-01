---
title: Use kits
description: Install packages with more components and templates, update them and share them with your team.
---

A kit is a package with more components, templates or both. You install it once and name it in the documents that use it.

Run this in a [project](../design/projects.md), a folder with a `druckform.yaml`:

```bash
druck kit add @druckform/consulting-kit
```

`use` at the start of a document turns on the kit's components. Save this as `check.md`:

```markdown
---
title: Kitchen check
use: [consulting]
---

# Findings

:::finding{severity=high id=F-01 title="The fridge is too warm"}
The fridge holds 9 °C. The limit is 7 °C.
:::
```

Check and render it. `druck lint` [needs Node 26](#kits-with-code-need-node-26) for documents with this kit:

```bash
druck lint check.md
druck render check.md
```

If a document uses a component without naming its kit, `druck lint` says what to add:

```
[error] finding check.md:7: Unknown component 'finding'. It is part of @druckform/consulting-kit: add `use: [consulting]`.
```

[The consulting kit](consulting.md) describes all components of this kit. For any other kit, this command lists them with their options and an example each:

```bash
druck components --template base --use consulting --json
```

## Where kits come from

| Source | Command |
|---|---|
| npm, newest version | `druck kit add @druckform/consulting-kit` |
| npm, a range of versions | `druck kit add @druckform/consulting-kit@^1.0.0` |
| git, a tag, branch or commit | `druck kit add git+https://github.com/druckform/consulting-kit#v1.0.0` |
| a packed file | `druck kit add ../menu-kit-0.1.0.tgz` |
| a folder | `druck kit add ../menu-kit` |

npm kits need the command `npm`, git kits need `git`. For a private registry, druckform uses the login from your npm settings. A kit in a folder is used in place, so a change to it has an effect at the next render.

### For one project or for all your documents

In a project, `druck kit add` installs the kit for that project. Outside a project, or with `-g`, it installs the kit for you, and you can use it in all documents that don't belong to a project:

```bash
druck kit add -g @druckform/consulting-kit
```

A project sees only the kits it lists. To use one of your own kits there, add it by name:

```bash
druck kit add user:@druckform/consulting-kit
```

Everyone else who works on the project then needs the kit in their own list too. In a shared project, add the kit from npm or git instead.

## Names

`use` takes one name or a list. Official kits have a short name: `consulting` stands for `@druckform/consulting-kit`. Put the full name of a kit in quotation marks, because YAML doesn't allow `@` at the start of a value:

```yaml
use: [consulting, "@corner-cafe/menu-kit"]
```

You can choose a short name when you add a kit:

```bash
druck kit add ../menu-kit --alias menu
```

Then `use: [menu]` works in this project.

A kit's template has the name of the kit. Naming it doesn't turn on the kit's components, so write both if you need both:

```yaml
template: "@corner-cafe/menu-kit"
use: ["@corner-cafe/menu-kit"]
```

If a kit has several templates, add the name of the template: `"@corner-cafe/menu-kit/letter"`. `druck templates` lists them all.

### Prefixes

If two kits have a component of the same name, `druck lint` reports an error. Give one of them a prefix, which goes in front of all its component names:

```markdown
---
title: Kitchen check
use:
  - { kit: consulting, prefix: audit }
---

# Findings

:::audit-finding{severity=high id=F-01 title="The fridge is too warm"}
:::audit-impact
Milk spoils before its date.
:::
:::

See :ref[F-01]{kind=audit-finding}.
```

The names without the prefix don't work in this document.

## Share a project and its kits

`druck kit add` lists the kit in `druckform.yaml` and writes a second file, `druckform.lock`. The lock file records the exact version of every kit, where it came from and its checksum. Put both files under version control. Everyone then renders with the same kits.

The exception is a kit from a git branch: `druck kit install` fetches the newest commit of the branch and changes the lock file. Name a tag instead, such as `#v1.0.0`.

After you clone or update a project, install its kits:

```bash
druck kit install
```

If the content of a kit doesn't match its checksum, the command stops. `druck render` never downloads kits. If one is missing, it tells you to run `druck kit install`.

Kits from a folder have no fixed version. What is in the folder when you render counts.

## Update and remove

See whether your kits have newer versions:

```bash
druck kit outdated
```

```
Kit                        Locked  Wanted  Latest/Newer
@druckform/consulting-kit  1.0.0   1.0.0   1.0.0
```

"Locked" is the version you have, "Wanted" the newest one in the range that `druckform.yaml` allows. Update all kits, or a single one by name:

```bash
druck kit update
druck kit update @druckform/consulting-kit
```

What happens depends on the source:

| Source | `druck kit update` |
|---|---|
| npm | installs the newest version in the range. `^1.0.0` allows all versions below 2.0.0. |
| git branch | moves to the newest commit |
| git tag, commit, packed file | stays. Run `druck kit add` with the new tag or file. |
| folder | always current |

To go beyond the range of an npm kit, run `druck kit add` with its name again.

Remove a kit from the project with:

```bash
druck kit remove @druckform/consulting-kit
```

All these commands take `-g` for your own kits. `druck kit list` shows the kits you can use here. Copies of removed kits stay on your computer. `druck kit prune` deletes those that no project needs, and with `--dry-run` it only lists them.

## What asks for your approval

Some kits and projects contain program code. druckform runs it with few rights:

- Code in a kit can read the files of the kit. Code in a project can read the folders `components` and `templates` of the project.
- It can't write files, start programs, use the network or read environment variables.

This doesn't protect you from every malicious program. There is also a gap: on your own computer, project code can use the network if your Node is older than version 26. In Docker it can't.

Commands such as `druck lint`, `druck doctor` and `druck components` run the code with these rights and don't ask you. If a kit or project needs more, such as network access, it has to [say so](../extend/permissions.md). druckform then asks you before it gives the code more rights.

`druck kit add`, `druck kit install`, `druck kit update`, `druck render` and `druck preview-component` ask in the terminal. When a program such as Claude runs them, they can't ask. Then open a terminal yourself, go to the project's folder and run:

```bash
druck approve
```

It shows what the project and each of its kits want to do and waits for your answer. For your own kits, those added with `-g`, run it in a folder outside any project.

Agree only if you trust the author. Code with network access can send your text anywhere. Code that may start programs can do anything you can do on your computer.

Your approval is valid on your computer and covers the rights, not the code:

- For a kit, it applies to this kit from this source. A new version from there that wants no more than before runs without a new question. druckform asks again if the kit wants more or comes from another source.
  - Another tag or branch of the same git repository counts as the same source. A kit added by its commit hash is approved for that commit only.
  - For a packed file, the source is its path. A file with another name or in another folder asks again, a new file in the same place doesn't.
- For a project, it applies to the folder. If the code changes later, for example through `git pull`, it runs with the same rights and without a new question. druckform asks again if the project wants more or you move it.

Kits that ask for nothing, such as the consulting kit, need no approval.

Without Docker, the LaTeX code of a kit can read and write files on your computer. Use `--engine docker` for kits you don't know.

## Kits with code need Node 26

If a kit contains code, `druck lint`, `druck doctor` and `druck components` need Node 26 or later for documents and templates that use it. With an older version they stop:

```
[error] template: Kit '@druckform/consulting-kit' contains code and needs Node 26 or later; this is Node 22.23.5. Upgrade to Node 26, or render with --engine docker.
```

`druck render` works with every supported version of Node if it uses Docker.
