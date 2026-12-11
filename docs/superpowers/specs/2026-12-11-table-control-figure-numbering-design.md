# Table control, document language and per-section numbering — design

Date: 2026-12-11 · Status: approved

## Intent

Authors of long reports need tables that behave like figures: a numbered
caption, a label to reference, column widths they choose, and a compact or
numeric style. They also want figures and tables numbered per chapter
("6.2"), lists of figures and tables, and captions in the document's language
("Tabelle", "Abbildung").

Today `block:table` receives only alignments, header and rows, so templates
guess column widths and nothing can be captioned. No template sets a document
language, so every LaTeX-generated label is English.

## Goals

1. A table can carry a caption, an id, column weights and classes, written in
   Markdown.
2. A captioned table is numbered and referenceable with `:ref[id]{kind=tab}`.
3. Base supports `.compact` and `.numeric` table classes, plus opt-in
   automatic right-alignment of numeric columns.
4. Frontmatter `lang:` switches LaTeX's generated labels to that language.
5. Frontmatter `figure-numbering: section` numbers figures and tables per
   level-1 section.
6. `::list-of-figures` and `::list-of-tables` leaf components.

## Non-goals

- A `:::table{…}` wrapper directive. The attribute line covers the same need.
- Long tables that break across pages (`longtable`/`xltabular`).
- Reading chapter numbers from heading text. LaTeX numbers headings; the
  Markdown carries no numbers.
- Languages beyond the six listed below.
- The MCP package (`druckform-mcp`): it must still build and pass its tests,
  nothing more.

## Anti-goals

- A document without `lang:`, `figure-numbering:` or table attributes must
  render a byte-identical LaTeX body to today. The only allowed preamble change
  is the caption package added to `block:table`'s static preamble, in
  documents that contain a table (builder's call, see §3).
- A captioned table must not float away from the text that introduces it.

## Approaches considered

- **Table syntax.** Attribute line after the table (picked: Pandoc/Quarto
  convention, least typing) versus a `:::table{…}` wrapper (same power, more
  typing) versus both (two ways to do one thing).
- **Table placement.** In place with `\captionof{table}` (picked: stays where
  the author put it) versus a `table` float (LaTeX-idiomatic, but drifts to
  another page).
- **Where `lang` lives.** Engine core in the composer (picked: every template
  gets it, even one with its own `document` shell) versus base `document`
  shell (a template overriding the shell silently loses it).
- **Per-section numbering.** LaTeX `\counterwithin` (picked: correct with
  `\appendix`, no parsing) versus counting headings in TypeScript (duplicates
  LaTeX, breaks with appendices).

## Design

### 1. Table attribute line

Syntax: a paragraph consisting solely of one `{ … }` block, directly after a
table, separated by a blank line:

```markdown
| Rank | Product | Score |
|---|---|---|
| 1 | Alpha | 82.0 % |

{caption="Shortlist after recalculation" #shortlist widths="1,5,2" .compact}
```

- The braces' content is parsed with the existing
  `parseDirectiveAttributes` (`src/parse/directive-attrs.ts`): `#id`,
  `.class`, `key=value`.
- Recognised keys: `caption`, `id` (via `#id`), `widths`, classes.
  Any other key is a lint **warning** `unknown table attribute '<key>'` and is
  ignored.
- `parseDirectiveAttributes` is lenient and never fails: malformed input
  (e.g. an unbalanced quote) yields whatever keys its regex finds, and stray
  ones surface as unknown-key warnings.
- Only the first `{ … }` paragraph after a table is consumed; a second one
  stays ordinary text.
- The paragraph is consumed: it renders nothing of its own. A `{ … }`
  paragraph anywhere other than directly after a table stays ordinary text.
- Without the blank line, GFM treats the line as another table row. The
  builder may additionally accept that form (a last body row whose only
  content is a `{ … }` block in the first cell); not required.
- **Breaking change** (release notes): an existing `{…}` paragraph that
  directly follows a table is now read as table attributes and no longer
  printed.

### 2. `BlockElement` table payload

```ts
{
  kind: "table";
  alignments: Array<"left" | "center" | "right" | null>;
  header: string[];
  rows: string[][];
  attrs: {
    caption?: string;   // pre-rendered inline LaTeX (inline Markdown allowed)
    id?: string;        // raw id; components label it as tab:<sanitizeLabelId(id)>
    widths?: number[];  // only present when valid (count matches, all > 0)
    classes: string[];
  };
}
```

`attrs` is always present (`{ classes: [] }` for a plain table), so overrides
need no undefined check. Adding a field is not breaking for overrides that
ignore it; they simply render no caption.

### 3. Base `block:table` rendering

- **Caption** (when `caption` is set): rendered above the table with
  `\captionof{table}{…}` followed by `\label{tab:<sanitized id>}` when an id is
  present. Caption and table must not be split by a page break (e.g. both in a
  non-breaking `minipage` of `\linewidth`, or an equivalent). `capt-of` (or
  `caption`) goes in the component's static preamble; component preambles
  are static, so every document with a table gets it. Uncaptioned tables
  render the same body as today.
- A captioned table inside a container (e.g. `:::figure`) is left alone: no
  lint, no special casing.
- **widths**: relative weights `w1..wn`; column `i` becomes
  `>{\hsize=<f_i>\hsize …}X` with `f_i = n · w_i / Σw` (tabularx requires the
  factors to sum to the column count). Alignment prefixes combine with the
  `\hsize` prefix. `widths="1,3"` gives the second column three times the
  first.
- **`.compact`**: smaller font (`\small`) and tighter rows
  (`\arraystretch` below 1), scoped to the table.
- **`.numeric`**: columns with **unset** Markdown alignment whose body cells
  are all numeric are right-aligned. Explicit alignment always wins.
- **Frontmatter `table-numeric-align: "true"`**: applies the `.numeric`
  behaviour to every table in the document.
- **Numeric cell** (for `.numeric`): after trimming, an optional sign,
  digits with optional `.`/`,`/`'`/space/thin-space group or decimal
  separators, and an optional short non-letter suffix or `%`/currency unit
  (`82,0 %`, `1.234`, `-5`, `268 T€`, `12 $`). Empty cells are ignored; a
  column of only empty cells is not numeric. The exact regex is the builder's
  call; the examples above must match, plain words must not.

### 4. Table references

`ref`'s `kind` enum gains `tab`: `:ref[shortlist]{kind=tab}` emits
`\ref{tab:<sanitized>}`, the same sanitisation `figure` and `ref` share.

### 5. Document language (`lang`)

- Frontmatter `lang`, declared in base `template.yaml` (optional string, no
  default).
- Supported values and babel option: `en` → `english`, `de` → `ngerman`,
  `fr` → `french`, `es` → `spanish`, `it` → `italian`, `nl` → `dutch`.
- When `lang` is set, the composer emits `\usepackage[<option>]{babel}` in the
  engine core (after `fontspec`, before `hyperref`). The composer always writes
  `\documentclass` plus the engine core before the template's `document`
  shell, and the engine is XeTeX (tectonic), so this order is guaranteed.
- No bundled template sets a language today. A template that loads babel or
  polyglossia itself conflicts with `lang`; documented, not detected. When unset, nothing is
  emitted (anti-goal: byte-identical output); LaTeX's defaults are English.
- Unknown value: lint **error** `unknown lang '<v>' (supported: en, de, fr, es, it, nl)`;
  render fails with the same message before invoking LaTeX.
- Effect: caption prefixes, `\contentsname`, `\listfigurename`,
  `\listtablename`, `\today`, hyphenation.

### 6. Per-section numbering

- Frontmatter `figure-numbering: global|section`, declared in base
  `template.yaml`, default `global`.
- `section`: the composer emits `\counterwithin{figure}{section}` and
  `\counterwithin{table}{section}` after the engine core. Numbers read
  `<section>.<n>` and reset at every level-1 heading (base maps level 1 to
  `\section`). Starred `\section*` does not step the section counter, as in
  plain LaTeX. After `\appendix` (consulting's `::appendix`) sections are
  lettered, so numbers read `B.1` with no extra work.
- Invalid value: lint **error** `figure-numbering must be 'global' or 'section'`;
  render fails with the same message.
- A template that maps level-1 headings to `\chapter` is out of scope; its
  author redefines the counters in a component preamble.

### 7. List components

Base leaf components `list-of-figures` and `list-of-tables` emit
`\listoffigures` and `\listoftables`. Titles are localised by babel via `lang`.
Uncaptioned tables do not appear in the list.

### 8. Lint findings

All carry file and line of the attribute line, and are computed on the
profile-filtered tree like the other lint findings.

| Condition | Severity | Message |
|---|---|---|
| `widths` count ≠ column count | error | `widths has <k> values but the table has <n> columns` |
| `widths` value not a positive number | error | `widths must be positive numbers: '<raw>'` |
| `#id` without `caption` | warning | `table id '<id>' has no caption, so it has no number to reference` |
| unknown key | warning | `unknown table attribute '<key>'` |
| `:ref[x]{kind=tab}` with no table id `x` | warning | `unresolved table reference: <x>` |

A table id counts as defined if it appears on a visible table anywhere in the
profile-filtered tree, across all included files (LaTeX labels are global).
A table hidden by the profile does not count, matching how stage 3 treats
hidden headings.
| unknown `lang` | error | see §5 |
| invalid `figure-numbering` | error | see §6 |

On an invalid `widths`, render drops `widths` (equal columns) and still
produces the PDF; lint is the hard gate, as with other findings.

### 9. Documentation and release notes

- `docs/authoring.md`: table attribute line, `lang`, `figure-numbering`,
  list components, `kind=tab`.
- `docs/extending-druckform.md`: the table `attrs` payload.
- Both `claude-plugin/skills/druckform*/SKILL.md` files.
- Changeset with **Breaking changes** first (the consumed `{…}` paragraph),
  then features.

## Acceptance tests

1. `widths="1,3"` gives column factors 0.5 and 1.5.
2. Caption plus `:ref[x]{kind=tab}` renders "Table 1" and a working link;
   with `lang: de` it reads "Tabelle 1".
3. Wrong number of widths → lint error with file and line.
4. `figure-numbering: section`: second figure in section 6 is "6.2"; the
   counter resets in section 7; after `::appendix` it reads "B.1".
5. `::list-of-figures` lists all captioned figures with page numbers;
   `::list-of-tables` lists captioned tables.
6. A document using none of these features produces byte-identical LaTeX.
7. `.numeric` right-aligns a column of `82,0 %`, `1.234`, `268 T€` but not a
   column containing a word, and never overrides explicit alignment.

## Left to the builder

- Exact numeric-cell regex (within §3's examples).
- How caption and table are kept together.
- Whether to also accept the no-blank-line form.
- `.compact` exact font size and stretch value.
- Whether the `examples` template's `fancy-table` override honours `attrs`
  (not required).
