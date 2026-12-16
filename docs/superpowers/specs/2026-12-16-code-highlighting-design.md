# Code highlighting

Status: draft for review, 2026-12-16.

## Intent

Reports often show code: configuration (YAML, nginx, Dockerfile, INI), shell
commands, and snippets in many programming languages. Some of these blocks point
the reader at specific lines ("line 12 disables TLS verification"). Today a
fenced code block prints as plain monospace text in a frame: the language after
the opening fence is parsed but ignored. This feature gives code syntax colours,
optional line numbers, and marked lines. The code can be written in the
document, read from a file, or appear inline in a sentence.

## Goals

- Fenced code blocks are coloured by their language (```` ```python ````), for
  the languages highlight.js knows (about 190, including the configuration
  formats above).
- Attributes on the fence line mark lines and switch on line numbers:
  ```` ```python {highlight="3,5-7" numbers} ````.
- A code file can be included, whole or as a line range, with the same
  attributes: `::code{src="deploy/nginx.conf" lines="10-40" highlight="12"}`.
- Inline code can name a language and is then coloured too:
  `` `kubectl get pods`{.sh} ``.
- Colours come from optional style tokens, with a print-friendly built-in
  theme as the fallback.
- Lint reports problems before render: unknown languages, marked lines outside
  the code, a missing file, a line range outside the file.

## Non-goals

- Captions, numbering, and a list of listings for code blocks. A code block can
  still be put in a `:::figure`. This may come later.
- Automatic language detection for blocks without a language. These stay plain:
  guessing is wrong often enough to mislead.
- Annotations next to lines (callout numbers, comments in the margin).
- Copy buttons and other interactive output. The output is a PDF.

## Anti-goals

- Code that prints differently from the source: changed characters, lost
  whitespace, lost or reordered lines. Highlighting may only add colour.
- A render that needs Python, Pygments, shell-escape, or anything else that is
  not in the Docker image today.
- A document that reads worse in GitHub, Obsidian or an editor than it does
  today.

## Constraints

- Tectonic, in the local and the Docker engine. Every new LaTeX package goes
  into `docker/tectonic-prewarm.tex` (`prewarm-sync.test.ts` enforces it).
- The SDK entry (`src/index.ts`) must not import the highlighter.
  External templates bundle the SDK; see `external-component-sdk.test.ts`.
- Code in the document is verbatim. Fenced code is not parsed for directives,
  comments, or Markdown, and that stays so.
- The fences that are already special (```` ```mermaid ````,
  ```` ```plantuml ````, and ```` ```csv ```` inside a chart) keep working
  unchanged.

## Approaches

1. **Highlight in druckform** with highlight.js (through `lowlight`, which
   returns a token tree), and typeset the result with `fvextra`. This covers
   about 190 languages and needs no external tools. Colours come from the
   style. The API is synchronous, so it fits the current composer.
   `fvextra` brings line breaking, line numbers and marked lines, and is the
   package `minted` builds on. **Chosen (user decision).**
2. **`listings` languages.** This is the smallest change, but there is no JSON,
   YAML, TypeScript, Go, Rust or Dockerfile, and Unicode support is weak.
3. **`minted`.** It looks very good, but it needs Python, Pygments and
   shell-escape, which work badly with Tectonic and the Docker image.

## Markdown syntax

### Fenced code

````markdown
```python {highlight="3,5-7" numbers}
import os

password = os.environ["PW"]
...
```
````

- The first word of the info string is the language, as today. An optional
  `{…}` attribute group follows, in the same syntax as table attribute lines
  (user decision). GitHub, Obsidian and editors read only the first word, so
  the file stays portable.
- Attributes:

| Attribute | Default | Meaning |
|---|---|---|
| `highlight` | none | Lines to mark: comma-separated numbers and ranges (`3,5-7`), counted as printed (see `lines`) |
| `numbers` | off; on when `highlight` is set | Line numbers in the margin |
| `start` | `1` | Number of the first line, for an excerpt that does not start at line 1 |

- The language is matched case-insensitively, against names and aliases
  (`py`, `sh`, `yml`, `js`, `ts`, `dockerfile`, …).
- An unknown language prints the block plain, with a lint warning that names it.
- No language prints the block plain, without a warning.
- `text`, `plain` and `plaintext` print plain, without a warning.
- An attribute group with no language (```` ``` {numbers} ````) is valid:
  the block is plain, with the attributes applied.
- A marked line is set off by a light band across the full width, and its
  line number is printed in bold.

### Code from a file

```markdown
::code{src="deploy/nginx.conf" lines="10-40" highlight="12,30-31"}
```

- `code` is a new leaf directive in the base template. It takes the fence
  attributes, plus:

| Attribute | Default | Meaning |
|---|---|---|
| `src` | required | File path, relative to the file that contains the directive (as for chart `src`) |
| `lang` | from the file extension | Language; overrides the extension |
| `lines` | whole file | Range to show: `10-40`, `10-` (to the end), or `-20` |

- Line numbers count the file's own lines. With `lines="10-40"` the first
  printed line is numbered 10. `highlight` uses those same numbers, so
  `highlight="12"` marks the file's line 12. `start` does not apply.
- Line numbers are on by default when `lines` is set, because an excerpt reads
  best with its real line numbers. `numbers=false` turns them off.
- Language from the extension: the extension is looked up as a highlight.js
  alias (`.py`, `.ts`, `.yml`, `.json`, `.sh`, `.go`, `.rs`, …), plus a small
  map for files highlight.js does not know by extension (`Dockerfile`,
  `Makefile`, `.conf` is left plain). If nothing matches, the file prints plain
  with a lint warning that suggests `lang=`.
- The file is read as UTF-8. A leading BOM is dropped. `\r\n` becomes `\n`.
  Trailing newlines at the end of the file are not printed as empty lines.
- Why a directive and not a fence with `src`: an empty fence shows as an empty
  box in other viewers, and its attributes would hide that the content lives
  elsewhere. `::code{src=…}` reads as an inclusion. (My call; it mirrors
  `::chart{src=…}`.)

### Inline code

```markdown
Run `kubectl get pods -A`{.sh} and check `replicas: 3`{.yaml}.
```

- A `{.lang}` group directly after an inline code span (no space between them)
  names its language. The `.lang` form matches Pandoc and kramdown, and the
  table attribute lines' `.class` form.
- The group is consumed and does not print. Other viewers show it as text.
  That is the price of the syntax, and it is the same in Pandoc documents.
- Plain contexts print the span uncoloured: headings, table header cells,
  captions, link text and the TOC. Colour commands there would also end up in
  bookmarks and running heads.
- An unknown language prints the span plain, with a lint warning.

## Output

- Blocks are typeset with `fvextra`'s `Verbatim` with `commandchars`, so the
  highlighter's tokens can carry colour commands. Characters that are special
  there (`\`, `{`, `}`) are written as macros, as `minted` does, so every
  character prints as written.
- Long lines break at the line width, with a small continuation mark
  (`breaklines`). They also break at a non-space position when a line has no
  spaces (`breakanywhere`), so a long URL or base64 string cannot run off the
  page.
- Tabs are kept as tabs and shown with a width of 4 (`obeytabs`, `tabsize=4`).
- Blocks break across pages. A marked line keeps its band on the new page.
- The block keeps today's frame (a thin rule around it) and the style's mono
  font. Inline highlighted code uses the same mono font as plain inline code.
- Code inside boxes (callouts, list items) must keep working. Fenced code can
  appear in a list item or a callout today, and the new output must compile in
  the same places. Real-compile tests cover a callout and a list item.

## Colours

- Style colour tokens, all optional:
  - `codeKeyword`, `codeString`, `codeComment`, `codeNumber`, `codeFunction`
    (also titles and class names), `codeType` (also built-ins), `codeMeta`
    (preprocessor, decorators, YAML/INI keys), `codeVariable` (also
    attributes);
  - `codeAdded` and `codeRemoved` for `diff` blocks: the text colour of `+`
    and `-` lines;
  - `codeHighlight` for the marked-line band.
- highlight.js scopes map onto these eight groups. The builder fixes the table,
  so that every scope highlight.js emits for the common languages falls into a
  group or prints in the text colour.
- Fallback theme: a print-friendly light theme, with dark colours that also
  work in greyscale. Comments are grey and italic.
- The marked-line band is `codeHighlight` when the style has it, else `accent`
  at about 12% on white, else a light yellow.
- The colours are defined once in the preamble (`druckCode…` colours) so a
  style or shell can redefine them.

## Data path

- The engine highlights the code; the `block:codeblock` component typesets the
  result. This keeps the highlighter out of the SDK entry, and template
  overrides of `block:codeblock` keep receiving data.
- The `codeblock` element gets new fields; the existing ones keep their meaning:

```ts
{ kind: "codeblock";
  language: string | null;     // as written (first word), unchanged
  code: string;                // the text as written, unchanged
  highlighted?: string;        // LaTeX for the fvextra body: escaped and coloured
  lang?: string;               // the resolved highlight.js language, if any
  attrs: { highlight: number[]; numbers: boolean; firstLine: number };
}
```

- `::code{src=…}` produces the same element, so one component typesets both
  kinds of block. An override of `block:codeblock` covers both.
- Inline spans are rendered by the engine's inline renderer, the same place
  `\texttt` is emitted today. A new style macro, `\druckInlineCode{…}`, carries
  the span so a template can restyle inline code.
- The new element fields are additive, so this is not a contract version bump
  for overrides that only read `code` and `language`. It is still a breaking
  change in output: see the next section.

## Breaking changes

- Base code blocks change from `listings` to `fvextra`. A template or style
  that configures `\lstset` for code blocks no longer affects them.
- `code` becomes a component in the base template. A template that defines its
  own `code` component replaces it, as with any base component.
- A `{…}` group after the language on a fence line is now read as attributes.
  Before, it was ignored, so this only matters if a document already wrote
  `{…}` there.

## Lint

Lint and render share one validation path, and render stops before the compile
on errors (as for charts).

- Errors:
  - a `highlight` value that does not parse;
  - a marked line outside the printed lines;
  - `lines` that does not parse, or a range outside the file;
  - `src` missing, or the file cannot be read;
  - `numbers` with a value other than `true` or `false`;
  - `start` that is not a whole number of 1 or more;
  - an unknown attribute in a fence's `{…}` group.
- Warnings:
  - an unknown language (block, file or inline);
  - a file whose language cannot be told from its extension, without `lang=`.
- Locations: the file and line of the fence or directive. A bad range points
  at the directive.

## Interaction with existing features

- Visibility profiles: code inside `:::internal` or a draft block is filtered
  like every block. A hidden `::code` reads no file and reports nothing.
- Includes: a `src` path resolves against the included file's directory.
- Landscape pages: code blocks in `:::landscape` use the wider line.
- Code inside a `:::figure` is captioned by the figure, as it is today.
- `mermaid`, `plantuml`, and `csv` inside a chart: unchanged; they never reach
  the highlighter.

## Testing

- Unit tests:
  - attribute parsing;
  - range parsing and checks;
  - extension lookup;
  - escaping: every printable ASCII character, plus Unicode, round-trips. A
    test strips the colour macros back out of the generated LaTeX and
    compares the result with the source;
  - the scope-to-colour mapping;
  - inline spans in plain contexts.
- Real-compile tests (Tectonic installed):
  - a block in each of several languages (Python, YAML, JSON, shell,
    Dockerfile, diff);
  - marked lines across a page break;
  - code in a callout and in a list item;
  - an included file with `lines`;
  - inline highlighted code;
  - a very long unbroken line.
- The Docker end-to-end document gets a highlighted block, a `::code{src=…}`
  include and an inline span. It asserts a few code strings in the PDF text,
  so CI proves they compile in the image.

## Documentation

- `docs/authoring.md`: a "Code" section with the syntax, attributes, colours
  and examples.
- `docs/extending-druckform.md`: the new element fields, the colour macros,
  `\druckInlineCode`, and the overriding notes.
- Both skills: short entries.
- Changeset: minor, with the breaking changes above.

## Decisions

- Highlight in druckform with highlight.js and `fvextra` (user decision).
- The `{highlight="3,5-7" numbers}` attribute syntax on the fence line (user
  decision).
- Include code from files (user decision); as `::code{src=…}`, which is my
  call.
- Inline code with a language (user decision); in the `{.lang}` syntax, which
  is my call.
- Line numbers switch on automatically when lines are marked, and for file
  excerpts with `lines` (my call).
- Marked lines count as printed, which for file excerpts are the file's own
  line numbers (my call).
- No automatic language detection (my call).
- No captions or numbering for code blocks yet (my call).

## Left to the builder

- The exact highlight.js scope → colour group table, and the fallback colour
  values.
- The macro names for escaped characters and colour commands.
- The exact band and number styling of marked lines in `fvextra`.
- Whether all highlight.js languages are registered, or the common set plus the
  configuration formats. Keep the package size in mind; the full set adds a few
  MB to the install.
