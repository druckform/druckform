---
"@druckform/core": minor
---

Update zod to 4, including the `z` that `@druckform/core` re-exports. Components that
use plain objects, strings, enums, defaults and optionals need no change; a custom
component that uses an API zod 4 removed (for example `z.record()` with one argument)
has to be migrated. All components now share one copy of zod instead of each inlining
its own. In `druck components --json`, repeated param types are written out in place
instead of as `$ref`s that pointed nowhere.
