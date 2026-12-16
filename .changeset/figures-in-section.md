---
"@druckform/core": minor
---

Figures stay within their section: captioned figures and charts never float past the
next level-1 heading. The engine emits `\druckSectionBarrier` (a `\FloatBarrier` from
`placeins`, a no-op inside boxes) before every level-1 heading; a template that wants
figures to float freely redefines it as empty.

Links no longer print a red box in the PDF (`\hypersetup{hidelinks}`); they still work.
A document shell can colour them with `\hypersetup{colorlinks,...}`.
