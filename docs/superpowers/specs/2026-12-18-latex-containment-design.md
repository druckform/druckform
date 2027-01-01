# LaTeX containment in Docker

**Date:** 2026-12-18
**Status:** Approved 2026-12-18
**Part of:** kits, between steps 2 and 3 (see `2026-12-17-kits-overview.md`)

## Why

LaTeX from a document, a template or a YAML component can read any file the user can read and put
it into the PDF, and it can overwrite files. Tectonic's `--untrusted` only turns off shell escape.
A test on 2026-12-17: a four-line document read a file outside its folder into the PDF and replaced
an existing `.txt` file. Kits bring LaTeX from other people, including kits without any code.

## Decision

LaTeX is contained when druckform renders in Docker. Local renders stay as they are.

- In the image, Tectonic runs under Landlock, started through `setpriv`.
- Tectonic may read only what this render needs, and write only to the work folder and its package
  cache.
- A local render warns when the document uses an installed kit. Installed kits arrive in step 3,
  so the warning is built there; this step only records it.

## Approaches considered

| | Trade-off | Outcome |
|---|---|---|
| Contain every render: `sandbox-exec` on macOS, Landlock or bubblewrap on Linux, a warning elsewhere | Three mechanisms. `sandbox-exec` is deprecated by Apple; Ubuntu 24.04 has neither a new enough `setpriv` nor bubblewrap enabled by default. | Dropped for now, to keep it simple |
| **Landlock in Docker only** | One mechanism. Local renders are not protected. | **Chosen** |
| Locked folder (`chroot` as user `nobody`) in Docker | Works on the current image, but every font and the package cache must be copied into the folder at build time. | Not chosen |
| bubblewrap in Docker | Cannot create namespaces in a default container. | Not possible |

Everything above was tried on 2026-12-17 with Tectonic 0.15 (image) and 0.17 (macOS).

## What Tectonic may access in the container

| Access | Paths |
|---|---|
| Run | the Tectonic binary only |
| Read | `/usr`, `/etc/fonts`, `/var/cache/fontconfig` |
| Read | each file or folder druckform itself puts into the LaTeX: images of the document, paths returned by `ctx.asset` (including converted SVGs), diagram PDFs |
| Read and write | the render's work folder, Tectonic's package cache |

Nothing else, in particular not the mounted document, project, template or style folders as a
whole. Raw LaTeX that opens another file by its path fails in Docker with Tectonic's
"Permission denied" in the log.

Paths are allowed exactly, not their folder: allowing `assets/logo.png` does not allow
`assets/secret.pdf`. A path that is a folder (for example a font folder from `ctx.asset`) allows
everything below it.

## How it fits together

```text
render (in the container, DRUCKFORM_LATEX_CONTAINMENT=landlock set by the image)
  compose LaTeX, recording every path it puts into the document
  runTectonic(texPath, outputPdf, document, readable)
    setpriv --no-new-privs --landlock-access fs
            --landlock-rule path-beneath:execute,read-file:<tectonic>
            --landlock-rule path-beneath:<read>:/usr ... <each readable path> ...
            --landlock-rule path-beneath:<read+write>:<work folder> <cache>
            tectonic --untrusted ... (started in the work folder)
  copy the PDF out, as today: Node, not Tectonic, writes into the mounted folders
```

- The command line is built by a pure function, so it can be tested without Docker.
- The environment variable is set in the Dockerfile. Without it, `runTectonic` behaves as today.
  It also works on any Linux with `setpriv` 2.40 or later, but this is not documented as a feature.
- If `setpriv` cannot apply Landlock (kernel without it, or a container runtime that blocks it), the
  render fails with an error that says so. It never falls back to an uncontained render.
- The mounts stay writable. Tectonic cannot write to them anymore, and Node code is the subject
  of step 3. Read-only mounts would also break project components today: the TypeScript loader
  writes a temporary file next to each component.

## Docker image

- Base image moves from `node:22-slim` (Debian 12) to `node:22-trixie-slim` (Debian 13), which
  has `setpriv` 2.41. Step 3 moves Node to 26 anyway.
- Tectonic, fonts, Mermaid, PlantUML and the rest stay as they are.
- The package cache lives in the container and disappears with it, so a document cannot change
  how a later document looks. Step 3's shared LaTeX cache must keep that property, for example by
  mounting it read-only in the render.

## Tests

- Unit: the `setpriv` command line for a given work folder, cache and readable paths; that
  `runTectonic` uses it only when the variable is set; the "cannot apply Landlock" error.
- Unit: composing a document records the paths of its images, `ctx.asset` results and diagrams.
- Docker e2e (`tests/e2e/run-e2e.sh`): the existing fixtures still render. A new fixture with raw
  LaTeX tries to read a file that is mounted but not used by the document, and to overwrite a file
  in a mounted folder. The PDF does not contain the file's content, and the file is unchanged.

## Not included

- Containment of local renders, on any system.
- Diagram tools: PlantUML's `!include` can read other files, but only the document's author can
  write it, not a kit's LaTeX.
- Network limits for Tectonic: it needs the network to download packages, and TeX itself cannot
  open connections.
- The local warning for installed kits (step 3, see above).

## Left to the builder

- How the composer collects the readable paths (one list per render passed through, or the asset
  resolver and image code adding to it).
- The exact wording of the Landlock error.
