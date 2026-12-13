# Glossary terms and generated glossary — design

Date: 2026-12-12
Status: approach agreed; builder check done

## Intent

Long documents often carry a glossary appendix that someone maintains by hand.
Then the terms in the text and the entries in the glossary drift apart: some
entries are never used, and some terms in the text have no entry. druckform
should generate the glossary from the terms the text actually uses, take the
definitions from glossary files kept outside the document, and report terms that
have no definition.

## Goals

- `:term[API]` marks a term in the text. `:term[APIs]{key=API}` marks a different
  word form of the same headword.
- A frontmatter key `glossary:` names one glossary file or a list of them. A file
  is YAML that maps each headword to its definition. The files are merged in list
  order, and a later file can override an entry from an earlier one. This lets one
  shared glossary serve several documents while each document adds or rewords
  entries.
- `::glossary` renders every term used in the visible content, sorted for the
  document's language, with its definition. Each term in the text links to its
  entry.
- The first use of a term can be styled differently from later uses. Templates
  decide how; base uses italic for the first use and plain text after that.
- Optionally, each entry shows the page where the term is first used:
  `::glossary{pages=true}`.
- Lint reports a term with no definition (with file and line), each override
  between files, and broken glossary files.

## Non-goals

- Definitions written in the text (`:term[API]{def="…"}`) or as a map in the
  frontmatter. The user chose separate files only.
- Expanding abbreviations on first use, for example "API (application
  programming interface)".
- Matching plurals or inflections automatically. `key=` covers those cases.
- More than one glossary per document, glossaries per chapter, or an index.
- Markdown formatting inside definitions. Definitions are plain text (see
  "Decided by me").
- LaTeX's `glossaries` package (see Approaches).
- Fixing includes that point outside the directories the Docker relay mounts.
  That gap predates this work. Only glossary files get mounted here.

## Constraints

- Glossary files are read with the same YAML schema as the frontmatter
  (FAILSAFE plus implicit null and bool), so definitions stay exactly as written.
- Definitions and headwords pass through `escapeTeX`. Whitespace, including
  newlines, collapses to single spaces.
- Visibility applies. A term used only in internal or draft content does not
  count as used when that content is filtered out (client profile).
- MCP is being discontinued. It must still build and pass its tests, but gets no
  glossary work.
- This work builds on the `changelog-pdf-metadata` branch (PR #29), which adds
  `ctx.frontmatterData` and verbatim frontmatter. The branch `glossary` is stacked
  on it and is rebased onto main once #29 is merged.

## Approaches

1. **Engine index plus two base components (chosen).** Before rendering, the
   engine walks the visible document (includes too) and collects every `:term`. It
   loads and merges the glossary files and exposes the result to components
   through the render context. `term` and `glossary` are ordinary base components
   that templates can override. Section references (`:ref{kind=section}`) already
   work this way through a heading index.
2. **LaTeX `glossaries` package.** Rejected. Sorting needs makeindex or xindy,
   which tectonic does not run, so druckform would sort anyway. The package is
   also heavy and would add to the Docker warm-up.
3. **Collecting terms in a LaTeX side file**, the way `::todo-summary` uses
   `\@starttoc`. Rejected. Sorting by language is impractical in TeX, lint could
   not see the result, and missing definitions could not be reported.

## Design

### Frontmatter and glossary files

- `glossary:` is a string (one path) or a list of strings. Paths resolve relative
  to the root document's directory, like images. Absolute paths are allowed.
- Base `template.yaml` declares `glossary: { type: list, required: false }`.
  Like `changelog`, `glossary` is a reserved key and is checked in every template.
  A custom template that used `glossary:` for something else must rename that key.
  This goes in the changeset's Breaking changes.
- Each file is a YAML mapping from headword to definition:

  ```yaml
  API: Application programming interface, a documented way for programs to talk to each other.
  SLA: Service level agreement.
  ```

- The files are merged in list order. When a headword appears in more than one
  file, the last file wins, and lint reports a warning that names both files.
- Headwords match exactly and case-sensitively, after trimming and collapsing
  whitespace. `API` and `Api` are different headwords.

### `:term` (inline component)

- `:term[text]` displays `text` and refers to the headword `text`.
  `:term[text]{key=K}` displays `text` and refers to headword `K`.
- The default key is the plain text of the content: markup is dropped
  (`:term[*API*]` → `API`), then whitespace is trimmed and collapsed. An empty key
  is a warning, and the content renders as normal text.
- **First use** is the first occurrence of a headword in source order across the
  visible document, includes included. Later occurrences are subsequent uses.
- **Output:**
  - A defined term renders as `\druckTermFirst{<text>}` on first use and as
    `\druckTerm{<text>}` after that.
  - When the visible document contains a `::glossary`, the term is also wrapped
    in a link to its glossary entry.
  - The first use carries the anchor for the page shown by `::glossary{pages=true}`.
  - A term with no definition renders as plain text: no macro, no link. Lint and
    render report it as a warning.
- **Plain contexts.** In some places a link, an anchor or a first-use style would
  break the build or the output. Those places are:
  - headings;
  - figure and table captions;
  - link text (`[… :term[API] …](url)`, which would nest a link inside `\href`);
  - table header cells (a page-breaking table repeats its header on every page,
    so an anchor there would be emitted more than once).

  In these places a term counts as used, so it appears in the glossary. It renders
  as plain text, with no first-use style and no link, and it does not use up the
  first use. This keeps the table of contents, the lists of figures and tables, and
  the PDF bookmarks clean. Footnotes and table body cells are ordinary contexts.
  Component attribute values, such as a callout `title`, are not parsed for
  directives, so `:term` is not recognised there.
- Base defines `\druckTermFirst` (italic) and `\druckTerm` (plain), so that a
  template can redefine them without overriding the component.

### `::glossary` (leaf component)

- Parameter: `pages` (`true`/`false`, default `false`).
- Output: a list of the defined headwords used in the visible content, each with
  its definition. Base renders a `description` list.
  - Each headword carries the target that the terms link to.
  - With `pages=true`, each entry ends with `\druckPageRefText~\pageref{…}`,
    pointing at the term's first use. When a term is used only in plain contexts,
    its entry shows no page.
- No heading is emitted. Authors write their own (`## Glossary`), so it is
  numbered and listed in the TOC like any other section. This matches `::changelog`.
- **Sorting:** `Intl.Collator` with the document's `lang` (`en` when unset).
  Upper and lower case of the same letter sort together, and German Ä sorts
  with A. When the collator calls two headwords equal (`API` and `Api`), they are
  ordered by code point, so the order is always the same.
- Undefined terms do not appear.
- **Edge cases:**
  - No used, defined terms: renders nothing, plus a warning.
  - No `glossary:` frontmatter: renders nothing, plus a warning.
  - More than one `::glossary`: a warning. Each one renders, but links target the
    first.

### Render context

- Components get a read-only glossary view through the render context. It covers:
  - the sorted list of used, defined entries;
  - looking up a headword;
  - whether the document has a visible `::glossary`;
  - for `term`, whether the current occurrence is the first use, plus the link
    and anchor names.
- The exact names and types are left to the plan. They are exported from the SDK
  like `FrontmatterValue`.
- First use is tracked while the body renders, which happens in source order.
  Used terms and `hasGlossary` come from the pass over the visible document before
  rendering, so a `::glossary` placed before the first use still lists everything.
- `doctor`, `preview-component` and the test render helper get a working empty
  view, as `resolveSection` does today.

### Findings (lint and render)

- **Errors.** Render stops before LaTeX runs, in the same early exit that already
  reports changelog and nested-landscape errors.
  - `glossary:` is not a string or a list of strings.
  - A glossary file is missing or cannot be read. The finding names the path as
    written.
  - A glossary file is not valid YAML, including duplicate keys. The finding names
    the file and the parser's line.
  - The top level of a file is not a mapping.
  - A definition is not text (a list or a map), or is empty (`API:` with nothing
    after it, or `~`). A value YAML reads as a boolean (`true`) is kept as text,
    exactly as written.
- **Warnings.** Lint reports them. Render puts them into the warning gate, so the
  PDF is still produced.
  - A term has no definition. There is one warning per headword, not one per use.
    It points at the first use (file and line) and says how many times the
    headword is used.
  - A headword is overridden by a later file. The finding names both files.
  - A `:term` has an empty key.
  - `::glossary` has no `glossary:` frontmatter, or there are no used, defined
    terms.
  - There is more than one `::glossary`.
- Glossary files are read by one shared loader, used by lint, render and the
  composer. A malformed file never crashes druck.

### Docker relay

- When the relay runs render or lint in Docker, it also mounts the parent
  directory of every glossary file. To find those files it reads `glossary:` from
  the input document's frontmatter.
- Without this, a shared file outside the document directory and the working
  directory would be missing inside the container.

### Docs and release notes

- `docs/authoring.md`: a glossary section covering frontmatter, file format,
  merge order, `key=`, first use, `pages=true`, moving arguments and findings.
- `docs/extending-druckform.md`: the glossary view in the render context, and
  how to restyle with `\druckTermFirst` / `\druckTerm`.
- `docs/examples-gallery.md`: entries for `term` and `glossary`. The drift test
  requires one per component.
- Both skill files under `claude-plugin/skills/`.
- Changeset (minor). Breaking changes come first: `glossary` is a reserved
  frontmatter key in every template. New features follow.

## Acceptance tests

1. Three terms used and four defined: the glossary lists the three, sorted.
2. An undefined term used three times gives one lint warning, with the file and
   line of its first use and the count.
3. Two files define `API`: the later definition is rendered, and lint warns,
   naming both files.
4. With `lang: de`, `Änderung` sorts between `Abnahme` and `Betrieb`.
5. The first use renders with `\druckTermFirst`, later uses with `\druckTerm`.
   A use in a heading, caption, link text or table header renders plain and
   does not use up the first use.
6. Without `::glossary`, terms render without links.
7. A term used only inside `:::internal` is listed in the internal render and
   left out of the client render.
8. `pages=true` shows the page of the first body use. A hand render confirms the
   number and the link.
9. `:term[APIs]{key=API}` counts toward `API`.
10. A missing file, malformed YAML, a non-map top level and a non-text
    definition each give one clear error, and render stops before LaTeX.
11. The Docker mount list includes the parent directory of a glossary file
    outside the document directory.

## Decided by me (check these)

- **Definitions are plain text, not Markdown.** This is simpler and safe to
  escape. Markdown could be added later without breaking anything.
- **Matching is case-sensitive.** Abbreviations are often case-significant.
- **Headings, captions, link text and table header cells render the term
  plain.** This keeps the TOC, the bookmarks and the lists clean, and avoids
  nested links and repeated anchors. The cost is no link and no first-use style
  in those places.
- **One undefined-term warning per headword**, at its first use, with the count.
- **Ties in sorting break by code point.**
- **An empty definition is an error.** A boolean-looking value is kept as text.
- **`::glossary` emits no heading.** The author writes it, as with
  `::changelog`.
- **An override is a warning, not an error.** You asked for overrides to be
  allowed but visible.
- **First use is decided by the render pass, in source order,** not by LaTeX
  at typesetting time.

## Left to the builder

- The names and shape of the render-context glossary view and its SDK types.
- How `term` learns that it sits in a plain context. For example, a flag that
  the emitter sets when it renders those inline tokens.
- How link targets are named. They must not collide for headwords such as `C`
  and `C++`. Index-based names are one way.
- Macro definitions, and how base makes `\druckTermFirst` / `\druckTerm`
  redefinable.
- Where the shared loader and the findings live. `changelog-findings.ts` is the
  pattern to follow.
