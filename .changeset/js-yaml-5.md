---
"@druckform/core": patch
---

Update js-yaml to 5. Frontmatter reads as before: only plain `true`/`false` and empty
values are typed, everything else stays the string as written. An empty or
comment-only YAML source (frontmatter block, style, glossary) still counts as empty.
Template, component and style files are now read with the YAML 1.2 core schema: a date
such as `2026-01-01` stays a string, and merge keys (`<<:`) are no longer expanded.
