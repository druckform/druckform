---
"@druckform/core": minor
---

Templates can change the letterhead, the footer or another part of a page layout without replacing the layout. A component with `form: part` draws the part, the page layout places it with `{{part.letterhead}}` or `element.parts.letterhead`, and a template that builds on this one redraws it with a file of the same name. `druck doctor` reports parts that are missing or never placed. `druck components --json` can list the new `form` `part`, and `contractVersion` is `4`.
