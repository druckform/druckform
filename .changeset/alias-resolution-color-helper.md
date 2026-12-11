---
"@druckform/core": minor
---

Component aliases follow an overridden parent, and components get `ctx.color()`
for bare colour names.

**Breaking changes**

- **`RenderCtx` has a new required member `color(name)`.** Code that builds its
  own `RenderCtx` object (custom harnesses, test helpers calling `def.render`
  directly) must add it, e.g. `color: (n) => "druck" + n[0].toUpperCase() + n.slice(1)`.
  Components themselves need no change.
- **Aliases now resolve against the final component in the template chain.**
  `note`, `tip`, `warning`, `danger` and `infobox` (all `extends: base.callout`)
  render with a child template's `callout` once the child overrides it. Before,
  they kept rendering with `base`'s callout. A template that overrode `callout`
  and relied on the aliases staying on the old implementation must now give
  those aliases their own `source:`. The same applies to a child that only
  refines `callout`'s defaults (`callout: { extends: base.callout, defaults: … }`):
  those defaults now reach the aliases too, under each alias's own defaults.
- **Removing an alias's target is an error.** A template that tombstones
  `callout: null` while aliases still point at it now fails at load time
  (`Component 'note' extends 'callout', which is not defined in template '…'`).
  Previously the aliases silently kept the removed implementation. Tombstone or
  re-source the aliases as well.
- **Re-declaring an alias merges its defaults over the inherited alias's.**
  A child entry `note: { extends: base.callout, defaults: { accent: warning } }`
  now yields `{ variant: info, accent: warning }`; before, the inherited
  `variant: info` was dropped. A re-declared alias without its own
  `description`/`example` keeps the inherited alias's, not the target's.
  (Pointing an alias at a *different* target still starts fresh, as before.)

**New**

- Child templates that override a component no longer need to re-declare its
  aliases. Same-name refinements (`infobox: extends base.infobox`) keep
  following the overridden target too.
- `ctx.color("accent")` returns the bare xcolor name `druckAccent` for
  tcolorbox keys, `\rowcolor`, `\arrayrulecolor` and mixes like `druckAccent!20`.
  It throws on a name that is not a colour token of the style, so a typo fails
  with a clear message instead of a LaTeX "undefined color" error.
  `druck doctor` counts `ctx.color("x")` as a use of token `x`.
- Declarative components accept `type: color` params, which substitute
  `ctx.color(...)` the way `type: token` params substitute `ctx.token(...)`.
