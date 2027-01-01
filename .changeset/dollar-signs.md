---
"@druckform/core": patch
---

A dollar sign directly before an apostrophe or a backtick, as in `5$'s`, no longer makes the text after it disappear from the PDF or the text before it appear twice. Two dollar signs in a row in code and raw LaTeX are kept, and raw LaTeX inside a YAML component is no longer searched for slots such as `{{fm.title}}`.
