---
"@druckform/core": minor
---

Code highlighting: fenced code blocks are coloured by their language (highlight.js
names and aliases such as `python`/`py`, `bash`/`sh`, `yaml`/`yml`, `dockerfile`,
`diff`). An optional `{…}` group after the language marks lines
(`{highlight="3,5-7"}`: a light band and a bold line number), turns line numbers on
or off (`numbers`) and sets the first number (`start=10`).

`::code{src="deploy/nginx.conf" lines="10-40" highlight="12"}` includes code from a
file, relative to the file that contains it, with the file's own line numbers and the
language from its name (or `lang=`). Inline code takes a language with
`` `kubectl get pods`{.sh} ``.

Long lines wrap (also without spaces), tabs are kept, and blocks break across pages.
Colours come from the optional style tokens `codeKeyword`, `codeString`,
`codeComment`, `codeNumber`, `codeFunction`, `codeType`, `codeMeta`, `codeVariable`,
`codeAdded`, `codeRemoved` and `codeHighlight` (the band; otherwise a tint of
`accent`), with a print-friendly fallback. Lint and render check line numbers, ranges,
files and attributes with file and line, and warn about unknown languages.

The `codeblock` element gains `highlighted`, `lang` and `attrs`; overrides that read
only `code` and `language` keep working (the engine defines every code macro, so inline
code and `::code` compile under them too). Inline code in running text is now
`\druckInlineCode{…}` (by default `\texttt`), so a template can restyle it.

**Breaking changes**

- Base code blocks are typeset with `fvextra` instead of `listings`. A template or
  style that configures `\lstset` for code blocks no longer affects them.
- `code` is now a base component. A template that defines its own `code` replaces it.
- A `{…}` group after the language on a fence line is read as attributes. Before, it
  was ignored, so this only matters for documents that already wrote `{…}` there.
