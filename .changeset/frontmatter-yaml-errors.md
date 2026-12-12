---
"@druckform/core": patch
---

Malformed YAML in a document's frontmatter is now reported as a finding instead of crashing `druck lint` and `druck render`. The finding names the file and the source line: `frontmatter is not valid YAML: <reason>`. Render stops before LaTeX runs, and `--json` returns the usual error contract.
