# Alias resolution and colour-name helper — design

Status: approved approach, short design (small change). Target release 0.5.0.

## 1. Aliases follow the effective parent

### Intent
A component alias (`note: { extends: base.callout }`) should render with whatever
`callout` resolves to at the end of the template chain. Today a child template
that overrides `callout` with its own `source` still gets the parent's callout for
every alias declared upstream, because `template/resolver.ts` copies the parent's
`sourcePath` at the moment the alias entry is processed. Child templates must
re-declare every alias as a workaround.

### Approaches
1. **Aliases as references, resolved after the chain is merged (chosen).** An
   `extends` entry stores `aliasOf: <component>` plus its own defaults. Once every
   template in the chain is merged, aliases are resolved against the final entry
   of their target. Order inside a template file does not matter; alias chains
   work naturally.
2. **Eager re-pointing.** When a template overrides a component, re-point every
   alias that targets it. Smaller diff, but declaration order within a template
   becomes significant and alias-of-alias is easy to get wrong. Rejected.

### Design
- During the chain walk, `extends: <tpl>.<target>` records
  `{ aliasOf: target, defaults, description?, example? }` instead of copying the
  target's `sourcePath`.
  - Same-name refinement (`infobox: extends base.infobox`) is not an alias. It
    refines whatever `infobox` is at that point: it snapshots the current entry and
    merges defaults, exactly as today. If the current entry is itself an alias, the
    refinement stays an alias and merges defaults into it.
  - Re-declaring an alias in a child (`note: { extends: base.callout, defaults: … }`)
    replaces the alias entry; its defaults merge over the inherited alias's defaults.
  - A child giving the alias its own `source` turns it into a normal component
    (override wins, as today).
  - A tombstone (`note: null`) removes the alias.
  - A tombstone of a target (`callout: null`) removes only that name: aliases
    that reach it are frozen to the implementation they resolve to at that
    point.
- After the walk, resolve each alias by following `aliasOf` to a concrete entry:
  - `sourcePath` / `templateDir` come from the resolved target.
  - Defaults merge target → alias (each alias hop, outermost last).
  - `description` / `example` default to the target's when the alias has none.
  - Errors: target missing at the end of the chain →
    `Component 'note' extends 'callout', which is not defined in template '<leaf>'`;
    an alias cycle → error naming the cycle.
- The `extends unknown parent` check stays at declaration time (target must exist
  when the alias is declared), so typos still fail early.
- `ResolvedComponentEntry` is unchanged; consumers (`components`, `doctor`,
  rendering) see concrete entries only.

### Tests
- Child overrides only `callout`; `:::warning{title=…}` renders with the child's
  callout and the `warn` variant default (resolver unit test + a render test).
- Child overrides `callout` *and* re-declares `note` with extra defaults → child
  callout, merged defaults.
- Child tombstones `callout` while `note` still aliases it → `note` keeps the
  implementation it resolved to at that point (amended after an end-to-end
  template showed the error broke a realistic "hide callout, keep aliases" case).
- Existing `report` template (`infobox: extends base.infobox`) resolves unchanged.

## 2. Colour-name helper

### Intent
`ctx.token("accent")` returns the switch macro `\druckAccent`. tcolorbox keys
(`colback=`), `\rowcolor`, `\arrayrulecolor` and xcolor mixes (`druckAccent!20`)
need the bare colour name `druckAccent`. Authors build it by hand, which bypasses
token tracking, so `doctor` misses or misreports the dependency.

### Approaches
One sensible way: a sibling of `ctx.token`. A `{{color:accent}}` slot syntax for
declarative components was considered and rejected in favour of a `type: color`
param, which fits the existing param model (defaults, overrides via `defaults:`).

### Design
- `RenderCtx.color(name: string): string` returns `druck<Name>` (no backslash).
  It **throws** when `name` is not a colour token in the resolved style
  (`Unknown colour token 'x' (component '<name>'); defined: accent, …`). This is
  stricter than `ctx.token`, deliberately: the alternative is an opaque LaTeX
  "undefined color" error. (Builder's call where the component name is available.)
- Implemented wherever a `RenderCtx` is built: composer, `doctor`'s shell check,
  `preview-component`, test helpers.
- `doctor`'s TS source scan matches `ctx.color("…")` alongside `ctx.token` and
  `tokenRef`, so a component that declares the token (via `tokenRef` or
  `meta.requiredTokens`) produces no drift finding, and one that does not gets the
  same "uses token but does not declare it" warning.
- Declarative components: new param `type: color`. Behaves like `type: token`
  (default = token name, added to `requiredTokens`, overridable per param) but
  substitutes `ctx.color(value)`.
- Docs: the authoring skill's "color name vs. switch macro" section gets
  `ctx.color` and a tcolorbox example in both TS and declarative form.

### Tests
- A TS component using only `ctx.color("calloutBg")` + `tokenRef("calloutBg")`
  passes `doctor` and renders the right colour.
- `ctx.color("nope")` throws the named error; `ctx.color("blockgap")` (spacing
  token) throws too.
- Declarative `type: color` param emits the bare name and honours an override.

## Non-goals
- No change to `ctx.token` semantics.
- No new style token kinds.
