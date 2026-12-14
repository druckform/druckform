---
"@druckform/core": patch
---

A `:::landscape` block at the top level of an included file no longer fails with
"landscape must be at the top level of the document (it is inside 'include')". An
include now counts as top level for that check, as it already did for rendering;
a landscape nested inside a component in the included file is still an error.
