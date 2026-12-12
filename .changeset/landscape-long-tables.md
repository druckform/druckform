---
"@druckform/core": minor
---

Landscape pages through a new `:::landscape` container, and tables that break
across pages.

**Breaking changes**

- **Base tables are now `xltabular` and break across pages.** Every table's
  LaTeX output changes. A table is no longer part of the surrounding paragraph,
  so it is no longer indented. The space around it is `\medskipamount`. A
  captioned table is no longer kept on one page: its caption stays with the
  first rows, and the header row repeats.
- **Inside a box (pull quote, figure, minipage) a table keeps the previous
  non-breaking output, and so does a table that starts a list item, which keeps
  its bullet or number beside it.**
- **Templates that override `block:table` are unaffected.**

**New**

- `:::landscape` container: each block starts and ends on a new page, content
  can run over several landscape pages, and images, diagrams and tables size to
  the landscape page.
- `\druckLandscapeHook`, empty in the engine core, runs right after
  `\begin{landscape}`. Templates redefine it with `\renewcommand`, for example
  `\renewcommand{\druckLandscapeHook}{\thispagestyle{empty}}`.
- `druck lint` and render report a `:::landscape` nested inside another
  component as an error.
