---
title: Company plugins
description: Give everyone who works with Claude your kit and your writing rules in one plugin.
---

A company plugin gives Claude Code your kit and your rules for documents. Your colleagues install the plugin once, and Claude then writes documents in your company's look.

Create the plugin:

```bash
druck kit new @corner-cafe/house-kit --plugin --dir cafe-plugin
```

This makes a folder with these parts:

| Path | Content |
|---|---|
| `kit/` | the kit. [Create a kit](create.md) shows how to fill it. |
| `skills/house/SKILL.md` | instructions for Claude: how to install the kit, and your rules |
| `.claude-plugin/` | name and version of the plugin |

The plugin gets the name of the kit without `@corner-cafe/` and `-kit`, here `house`.

## Write your rules

Open `skills/house/SKILL.md` and add your rules to the section "Company rules" at the end. Short, clear instructions work best:

```markdown
## Company rules

- Use the template "@corner-cafe/house-kit" for every document.
- Add use: ["@corner-cafe/house-kit"] to the frontmatter, so that the components of the kit work.
- Write prices with two decimals and the currency: 4.50 EUR.
- Start every offer with a summary of at most five sentences.
- Put the allergens of each dish in an :::allergens block.
```

These rules are for a kit with a component `allergens`, like the one in [Create a kit](create.md#fill-it). Say which components your kit has and when to use each one. Leave the sections above as they are. They tell Claude to install the kit before it renders.

## Pack and publish

```bash
druck kit check cafe-plugin/kit
druck kit pack --plugin cafe-plugin
```

On a Mac, the first command needs [another folder for temporary files](create.md#check-it). The second one writes `cafe-plugin/kit.tgz` and copies the version of the kit into the plugin.

Push the folder `cafe-plugin` to a git repository, including `kit.tgz`. Everyone who should use the plugin needs access to the repository.

## Install it

Your colleagues need the [`druck` command and Docker](../start/install.md). If your kit contains code, `druck lint` and some other commands also [need Node 26](use.md#kits-with-code-need-node-26). In Claude Code they run:

```
/plugin marketplace add druckform/druckform
/plugin marketplace add corner-cafe/cafe-plugin
/plugin install house@house
```

The first line adds druckform's own plugin, which yours needs. The second line names your repository on GitHub. For other git servers, use the full address of the repository.

Then they ask for a document as usual: "Write an offer for a breakfast for 30 people and render it as a PDF."

If your kit contains code that [asks for permissions](use.md#what-asks-for-your-approval), each person has to run `druck approve` once. Claude tells them when.

## Publish a change

1. Change the kit or the rules.
2. Raise `version` in `kit/package.json`, even if you changed only the rules. Claude Code delivers a change only with a new version.
3. Run `druck kit pack --plugin cafe-plugin`.
4. Commit everything and push.

If the kit asks for permissions, everyone has to approve it again after you change it.

## Without druckform's plugin

Plugins that need another plugin work in Claude Code: in the terminal, in the desktop app and in VS Code. For other programs that read Claude plugins, make one that stands alone:

```bash
druck kit new @corner-cafe/house-kit --plugin --standalone --dir cafe-plugin
```

It contains a copy of druckform's instructions for Claude in `skills/druckform`. `druck kit pack` replaces this copy with the current one, so keep your rules out of it. Your colleagues then need only the second and third line from above.
