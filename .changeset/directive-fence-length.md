---
"@druckform/core": patch
---

Container directives accept fences of three or more colons, as in remark-directive:
a closing line needs at least as many colons as its opener, so `::::landscape` around
a `:::figure` … `:::` block now nests. Before, a fence with more than three colons was
left as plain text without a finding.

- A container still open at the end of its file is a warning in `druck render` and an
  error in `druck lint`.
- A closing fence with no open container stays as text and is a warning. Before, it
  ended the document there and the rest was dropped.
- `:::raw` blocks follow the same rule, so a longer fence (`::::raw`) can hold a `:::` line.
