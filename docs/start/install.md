---
title: Install
description: Install the druck command line tool, and optionally the Claude Code plugin that lets Claude write and render documents for you.
---

druckform turns a Markdown file into a typeset PDF. You install one command line tool, `druck`. It can be used directly, or through Claude Code, which writes the Markdown and calls `druck` for you.

## What you need

- Node.js 22.13 or later
- Docker, running, so that druckform can typeset documents without LaTeX installed on your machine

## Install the command line tool

```bash
npm install -g @druckform/core
```

This puts the `druck` command on your `PATH`. Check it:

```bash
druck --version
```

The first render that uses Docker downloads the druckform image. Later renders reuse it.

If the install fails with a permissions error, give npm a folder you own as its global prefix, or use a Node version manager such as nvm or fnm. Do not use `sudo`.

### Typeset without Docker

If you would rather not use Docker, install the typesetting tools yourself: Tectonic, PlantUML, Graphviz, mermaid and librsvg. `druck` uses them when it finds them on your machine and falls back to Docker otherwise. `--engine local` and `--engine docker` pick one explicitly. [Docker](../reference/docker.md) has the details.

## Use it with Claude Code

The Claude Code plugin adds a skill that teaches Claude how to write druckform documents and run `druck`. Install it from inside Claude Code:

```
/plugin marketplace add druckform/druckform
/plugin install druckform@druckform
```

The plugin needs the `druck` command from the previous step. [Use druckform with Claude Code](claude-code.md) shows how to work with it.

The plugin works wherever Claude Code runs: in the terminal, in the desktop app and in VS Code. In a claude.ai chat, Claude can write the Markdown and check it with `druck lint`, but the chat sandbox blocks the hosts that the typesetter loads its packages from, so the render has to happen elsewhere.

## Next step

[Write and render your first document](first-document.md), or [let Claude write it](claude-code.md).
