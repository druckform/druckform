---
"@druckform/core": minor
---

LaTeX is contained in the Docker image. There, Tectonic runs under Landlock: it can read
only the system folders and the files the render uses, and write only to its work folder
and its package cache.
Raw LaTeX that opens other files, such as `\input` of a file next to the document, fails in
the image. Renders without Docker, on your own toolchain, are not contained. The image now
uses Debian 13 (trixie), whose `setpriv` supports Landlock.
The Docker host needs Linux 5.13 or later with Landlock enabled. Templates that pass LaTeX
paths built from `ctx.templateDir` (for `\input`, a `.sty`, or fontspec `Path=`) must use
`ctx.asset` instead, which also takes a folder.
