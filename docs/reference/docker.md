---
title: Docker
description: When druckform uses Docker, what the image contains, and how to run it yourself or in CI.
---

druckform needs LaTeX and some other programs to make a PDF. If they aren't installed on your computer, it uses a Docker image that has them all.

## When Docker is used

`druck render` and `druck preview-component` look for four programs: `tectonic`, `rsvg-convert`, `mmdc` and `java`. If all four are there, druckform uses them. If one is missing, it runs the same command in Docker and says so:

```
druck: engine=auto → docker (missing tools below)
  ✗ tectonic       not found
  ✓ rsvg-convert   found
  ✗ mmdc           not found
  ✓ java           found
```

`druck kit check` renders the example of a kit, and chooses in the same way. If the kit contains code and your Node is older than version 26, it always uses Docker. All other commands, such as `druck lint`, run on your computer.

Choose yourself with `--engine`, or with the variable `DRUCK_ENGINE` for all commands. If you use both, `--engine` wins. For `druck kit check`, only the variable works.

```bash
druck render menu.md --engine docker
```

| Value | Effect |
|---|---|
| `auto` | the default, as described above |
| `docker` | always Docker |
| `local` | never Docker |

Docker has to be running. The first render downloads the image, which takes a while. The container gets the folder you are in, the folders of the files you name, and the project. Paths stay the same, and each container is removed when the command ends.

## The image

The image is `ghcr.io/druckform/druckform`, with the version of druckform as its tag. `druck` uses the one that matches its own version. The image runs on amd64 and arm64 and contains:

- `druck` with Node 26
- Tectonic for LaTeX
- Mermaid with Chromium
- PlantUML with Java and Graphviz
- `rsvg-convert` for SVG files
- the Liberation and Noto fonts

LaTeX in the image can read only the images of the document, the files that components pass to it, its own packages and its fonts. This uses Landlock, a part of Linux from version 5.13 on. On a Linux computer without it, the render stops with "LaTeX could not be contained".

Fonts of your computer aren't in it. [Styles](../design/styles.md#fonts) explains how to use your own.

| Variable | Example | Effect |
|---|---|---|
| `DRUCK_DOCKER_IMAGE` | `registry.example.com/druckform:0.9.0` | uses this image |
| `DRUCK_DOCKER_PLATFORM` | `linux/amd64` | sets the platform |

If a kit needs LaTeX packages, `druck kit install` prepares an extra image with them on your computer. `druck kit prune` deletes those that no project needs.

## Run the image yourself

You don't need Node for this. The image starts `druck`, so write the command and its options after the name of the image:

```bash
docker run --rm -v "$PWD:/work" ghcr.io/druckform/druckform:0.9.0 render menu.md
```

`-v "$PWD:/work"` gives the container the current folder, and `menu.pdf` appears there. The container sees nothing outside of this folder, so start in the folder of the project. Use a new container for each render, as `--rm` does. In a container that keeps running, a document can change the downloaded LaTeX packages for the documents after it. On Linux, the PDF belongs to the user `root`. The option `--user` of Docker doesn't work with this image.

## In CI

This job for GitHub Actions checks a document and keeps the PDF:

```yaml
name: Documents
on: push
jobs:
  pdf:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: docker run --rm -v "$PWD:/work" ghcr.io/druckform/druckform:0.9.0 lint offer.md --strict
      - run: docker run --rm -v "$PWD:/work" ghcr.io/druckform/druckform:0.9.0 render offer.md
      - uses: actions/upload-artifact@v7
        with:
          name: offer
          path: offer.pdf
```

Name a fixed version, so that the PDF doesn't change by itself.

If the project uses kits, install them first. This needs Node and the `druck` command in the job:

```yaml
      - uses: actions/setup-node@v7
        with:
          node-version: 26
      - run: npm install -g @druckform/core@0.9.0
      - run: druck kit install
      - run: druck render offer.md
```

`druck render` then uses Docker by itself. This works for kits that need no approval, such as the consulting kit. For a project without kits whose own components ask for permissions, see [Permissions](../extend/permissions.md#in-ci).
