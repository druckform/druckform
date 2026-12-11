---
"@druckform/core": minor
---

Documents can be rendered as a client or an internal version from one source,
with todos, draft content and a draft watermark.

**Breaking changes**

- **The default profile is `client`.** `:todo`, `:::internal`, `audience=internal`
  content and drafts are hidden unless requested, and `druck lint` fails on open
  todos by default. Use `--profile internal` (or frontmatter `profile: internal`)
  while writing, or `--allow-todos` to turn the todo check off.
- **`internal` and `draft` are reserved directive names**, like `raw` and
  `include`. Templates cannot define components with those names.
- **`audience` and `draft` are engine attributes on every directive.** A component
  param with either name no longer reaches the component; `druck doctor` reports
  an error.
- **An invalid `audience` value is an error** in `render` and `lint`. Only
  `internal`, `client` and `all` are accepted.
- **An invalid `audience` in a template's component defaults is an error** in
  `render` and `lint` (it used to be reported only by `druck doctor`).
- **An unclosed code fence is a lint error and a render warning.** It keeps every
  directive after it literal, including `:::internal` blocks.
- **`RenderCtx` gains required `profile` and `includeDrafts`.** Code that builds
  its own `RenderCtx` must add them.
- **`composeDocument` takes an optional trailing `visibility` argument** (default
  `client`, drafts hidden). Callers must pre-filter the tree with `filterVisible`.
- **`todo` and `todo-summary` are engine-managed.** A template's own `todo`
  component, or an alias of it, is dropped in client renders in every form
  (inline, leaf, container), and its uses are lint errors in the client profile.
- **Directive lines inside fenced code blocks are no longer parsed as
  directives.** A `:::` or `::name` line in a backtick or tilde fence stays literal
  text.

**New**

- `--profile client|internal` and `--include-drafts` on `render` and `lint`, with
  frontmatter `profile` and `drafts` as fallbacks. Render and lint print the
  effective profile and its source on stderr, and the JSON contracts carry
  `profile: { name, source, includeDrafts, draftsSource }`.
- Marking content: `:::internal`, `:::draft{note="..."}`, and the attributes
  `audience=internal|client|all` and `draft` on any directive, including includes
  (which hide the whole file). Hidden content is removed before diagrams and
  LaTeX, so it leaves no text and no table-of-contents entry.
- Alias `defaults` may set `audience` and `draft` (an always-internal alias such
  as `private: { extends: base.callout, defaults: { audience: internal } }`); the
  directive's own attributes win, and `druck doctor` reports an invalid
  `audience` in defaults.
- `:todo[text]{who=name}` and `::todo-summary` (internal profile only), the
  `todo` colour token, the `\druckTodoBox{who}{text}` hook and
  `\druckTodoSummaryTitle` (default "Open items").
- In the client profile, `druck lint` reports open todos and drafts as errors
  (`--allow-todos` turns the todo check off) and `druck render` reports them as
  warnings.
- Frontmatter `watermark: "DRAFT"` stamps every page of an internal render. It
  uses the `watermark` colour token and the `\druckWatermarkMark{text}` hook.
  Templates with their own `document` shell must add it themselves.
