---
title: Error messages
description: Messages of druck lint and druck render, with their cause and how to fix them.
---

Search this page for a part of the message. In the tables, `…` stands for names and numbers from your document.

A message starts with its kind and its place:

```
[error] table menu.md:12: widths has 3 values but the table has 2 columns
```

This one is about the table in line 12 of `menu.md`. `[error]` has to be fixed. `[warning]` means that the PDF is made, but something in it is probably not what you want. Messages without a line are about the beginning of the document or the project.

## Start and project

| Message | Cause and fix |
|---|---|
| `Document not found: …` | The path is wrong. It starts at the folder you are in. |
| `… is a folder, not a document` | Name the Markdown file in it. |
| ``Name the document, e.g. `druck render offer.md`.`` | The command needs a file. |
| `The PDF would replace the document …` | `--out` names the document. Choose a name that ends in `.pdf`. |
| `… is a folder. Name a PDF file with --out.` | Add the name of the file to the path. |
| `Template not found: '…'` | The name is wrong, or the template is in another project. `druck templates` lists those you can use. |
| `…druckform.yaml: unknown key '…'. Allowed: …` | The file takes only the keys in the message. |
| `…druckform.yaml: the style file '…' does not exist.` | The path starts at the folder of `druckform.yaml`. |
| `DRUCKFORM_TEMPLATES_DIR is no longer supported. …` | Remove this variable from your shell. See [Environment and files](environment.md#environment-variables). |

## Beginning of the document

| Message | Cause and fix |
|---|---|
| `frontmatter is not valid YAML: …` | A mistake in the block between the `---` lines. Often a value contains a colon and needs quotation marks: `title: "Plan: part one"`. |
| `Missing required frontmatter '…'` | The template needs this key. `druck render` still makes the PDF, with a gap. |
| `profile must be 'client' or 'internal' (got '…')` | Only these two [profiles](../write/profiles.md) exist. |
| `unknown lang '…' (supported: en, de, fr, es, it, nl)` | druckform has no texts in this [language](../write/language-and-metadata.md). |
| `figure-numbering must be 'global' or 'section'` | See [Figures](../write/figures.md). |
| `numberformat must be 'comma' or 'point'` | See [Charts](../write/charts.md). |

## Components

| Message | Cause and fix |
|---|---|
| `Unknown component '…'` | A typing mistake, or the component is in a kit that the document doesn't use. In the second case, the message names the line to add. `druck components --template base` lists the names. |
| `unclosed container '…' (opened at line …): close it with a ':::' line` | The block has no end. Add a line with `:::`. |
| `closing fence ':::' without an open container` | There is one `:::` too many, or the first line of the block is misspelled. |
| `unclosed code fence (opened at line …)` | The code block has no end. Add a line with the same number of backticks. |
| `unterminated HTML comment` | `<!--` without `-->`. |
| `Component '…' cannot be used inline` | Write it as a block: `:::note{title="…"}`. |
| `landscape must be at the top level of the document …` | Move `:::landscape` out of the other block. |
| `audience must be 'internal', 'client' or 'all' (got '…')` | Use one of the three. |
| `Component 'document' is renderer-internal …` | `document` is the page layout of a template. It can't be written in a document. |

If an option is missing or has a value that isn't allowed, the message is a list in JSON. `path` names the option. Here the title of a note is missing:

```
[error] note menu.md:3: [
  {
    "expected": "string",
    "code": "invalid_type",
    "path": [
      "title"
    ],
    "message": "Invalid input: expected string, received undefined"
  }
]
```

[The component reference](components.md) lists the options that are required.

## Links and references

| Message | Cause and fix |
|---|---|
| `unknown anchor: #…` | No heading has this [id](../write/text.md#name-the-target). |
| `link to file not included: …` | The link leads to a Markdown file that isn't part of the PDF. [Include it](../write/several-files.md), or link to a web page. |
| `no heading to link to in …` | The included file has no heading. Add one. |
| `link target … is hidden in profile …` | The heading is in a part that this version doesn't print. |
| `duplicate heading id '…'` | Two headings of a file have the same `{#id}`. Change one. |
| `unresolved section reference: …` | `:ref[…]{kind=section}` finds no heading with this id. |
| `unresolved table reference: …` | No table has this `#id`, or the table has no caption. |
| `Unknown reference type '…'; known types: …` | `kind` takes the types in the message. Those of a kit work only if the document uses the kit. |

A link or section that can't be found prints as plain text. A wrong `:ref` to a figure prints `??`, and `druck lint` says nothing about it.

## Included files

| Message | Cause and fix |
|---|---|
| `include: … not found (from …)` | The path starts at the folder of the file with the `::include`. |
| `include: missing file path` | Write the path in brackets: `::include[drinks.md]`. |
| `include: shift must be an integer, got "…"` | Use a whole number: `{shift=1}`. |
| `include cycle: … → …` | The files include each other. Remove one of the lines. |
| `include depth exceeds 10` | Too many files include one another. Include some of them from the main document. |
| `… is included more than once …` | The text appears twice. Links lead to one of the two places. |
| `frontmatter of … ignored …` | Only the block at the start of the main document counts. Delete the one in the included file. |
| `setext heading "…" … not shifted …` | The heading is underlined with `===` or `---`. Write it with `#`. |

## Tables

| Message | Cause and fix |
|---|---|
| `widths has … values but the table has … columns` | Give one number for each column. |
| `widths must be positive numbers: '…'` | Write numbers above 0, separated by commas: `widths="1,3"`. |
| `table id '…' has no caption, so it has no number to reference` | Add `caption="…"` to the line below the table. |
| `unknown table attribute '…'` | See [Tables](../write/tables.md#attributes). |

## Code

| Message | Cause and fix |
|---|---|
| `cannot read '…'` | `src` starts at the folder of the Markdown file. |
| `unknown language '…'; the code is printed without colours` | A typing mistake, or a language without colours. |
| `unknown attribute '…' (known: highlight, numbers, start)` | Code blocks take only these three. |
| `start must be a whole number of 1 or more` | `start` is the number of the first line. |
| `highlight: line … is outside the code (lines …)` | Lines count from `start`, and with `::code` from the beginning of the file. |
| `lines: … is outside the file …` | The file is shorter than that. |
| `numbers must be true or false` | Write `numbers`, `numbers=true` or `numbers=false`. |

## Charts

| Message | Cause and fix |
|---|---|
| `type must be one of …` | Use a type from the message. |
| `chart body must be exactly one Markdown table or one csv code block` | Remove other text from the block. |
| `no column '…' (columns: …)` | `x`, `y` and similar options need the exact heading of a column. |
| `'…' is not a number …` | Write only the number, and the unit in `unit`. If the data has a decimal comma, set `numberformat=comma`. |
| `… empty cell …` | This type needs a value in every row. |
| `row … has … fields, the header has …` | A row of the CSV data has too many or too few values. Put values with a comma in quotation marks. |
| `cannot read '…'` | `src` starts at the folder of the Markdown file. |
| `colors: no colour token '…' in the style` | `colors` takes names from the [style](style.md#colours), not values such as `#FF0000`. |
| `id needs a caption …` | Only charts with a caption have a number. |
| `chart with its own caption inside a figure: remove one caption` | The chart is a figure already. Remove `caption` or the `:::figure`. |
| `a pie chart needs exactly one value column …` | Choose the column with `y`. |
| `a … chart cannot show negative values …` | Use a bar chart. |
| `a radar chart needs at least 3 rows …` | Add rows, or use a bar chart. |
| `a waterfall cannot start with a total row` | The first row is the start value. Give it another name. |
| `a risk matrix needs a likelihood column …` | Name the columns with `likelihood` and `impact`, or use the [words](components.md#chart) for your language. |
| `… is not a whole number from 1 to …` | Likelihood and impact are numbers up to `levels`. |
| `show-data table has … rows …` | In a figure, the table can't continue on the next page. Leave out `caption` or `show-data`. |

## Glossary and changelog

| Message | Cause and fix |
|---|---|
| `glossary file not found: …` | The path starts at the folder of the document. |
| `::glossary is used but the frontmatter names no glossary files` | Add `glossary: terms.yaml` at the start of the document. |
| `::glossary is used but no defined terms are used` | The list is empty. Mark words with `:term[…]`. |
| `term '…' has no glossary definition …` | Add the word to the file, or name the entry with `key`. |
| `term has an empty key` | `:term[]` contains no word. |
| `glossary term '…' in … overrides …` | Two files define the word. The later file counts. |
| `::glossary is used more than once …` | Words link to the first list. Remove the other one. |
| `::changelog is used but the frontmatter has no changelog entries` | Add [`changelog`](../write/glossary.md#changelog) at the start of the document. |
| `changelog entry … has no '…'` | Every entry needs `version` and `change`. |
| `changelog entry … has unknown key '…'` | A typing mistake. |
| `changelog entry … must be a map with version and change` | Write `- version: "1.0"` and below it `change: …`. |

## Versions and drafts

| Message | Cause and fix |
|---|---|
| `open todo: …` | The document for your client still has an open point. Settle it, or check with `--allow-todos` or `--profile internal`. |
| `draft content rendered in the client profile` | You print drafts into the version for your client. Leave out `--include-drafts` and `drafts`. |

## Style

| Message | Cause and fix |
|---|---|
| `Invalid style.yaml: …` | The path in the message names the place, for example `/tokens/colors/accent`. The message says `style.yaml` for a file with any name. |
| `… must NOT have additional properties` | There is a [key](style.md) that druckform doesn't know. |
| `must have required property 'tokens'` | Colours, fonts and the page stand below `tokens:`. |
| `… must match pattern "^#[0-9A-Fa-f]{6}$"` | Write colours with six digits and in quotation marks: `"#00695C"`. |
| `ENOENT: no such file or directory …` | The file after `--style` doesn't exist. |
| `diagrams.mermaid.themeVariablesRef: the theme file '…' does not exist.` | The path starts at the folder of the style file. |

## Kits and permissions

| Message | Cause and fix |
|---|---|
| `Kit '…' is listed in … but not installed.` | Run `druck kit install`. |
| `Kit '…' is not available. …` | The project doesn't have this kit. Add it with [`druck kit add`](commands.md#druck-kit-add). |
| `… ask for permissions that are not approved …` | The code of the project or a kit wants to do more than usual. Read [What asks for your approval](../kits/use.md#what-asks-for-your-approval). |
| `… The component needs the permission '…'. …` | A component does something it didn't ask for. If it is yours, see [Permissions](../extend/permissions.md). |
| `… but kit '…' is not active. Add it to 'use' …` | The template builds on a component of this kit. Add the kit to `use` in the document. |

Two kits with a component of the same name, and how to use both, are in [Names](../kits/use.md#names).

## Images and diagrams

These messages come from `druck render`. `druck lint` doesn't look at images and diagrams.

| Message | Cause and fix |
|---|---|
| `Unable to load picture or PDF file '…'` | The file doesn't exist. The path starts at the folder of the document, or at the folder after `--assets`. The message appears also for images in a format other than PNG, JPG and PDF. |
| `mermaid rendering failed: …` | A mistake in the diagram. The first lines show the place with `---^`. The number of the line doesn't match your document. |
| `PlantUML rendering failed: Error line … in file: …` | A mistake in the diagram. The line counts from the start of the code block. |

## LaTeX

LaTeX makes the PDF. Its messages are short, and the place is missing or only near the mistake. The file `<name>.druck.log` next to the PDF has all the details.

| Message | Cause and fix |
|---|---|
| `Undefined control sequence` | LaTeX doesn't know a command. In a document without LaTeX code of its own, look for `accent` with a name that the style doesn't have. In a component, a package is missing in `preamble`, or the style has no colour of this name. |
| `The font "…" cannot be found.` | The name is wrong, or the font isn't installed where druckform typesets. [Styles](../design/styles.md#fonts) lists the fonts in the Docker image. |
| `LaTeX Error: Can be used only in preamble.` | `\usepackage` stands in `:::raw`. Put it into the `preamble` of a [component](../extend/first-component.md). |
| `LaTeX Error: Option clash for package …` | A template loads a package with other options than druckform, often `geometry` or `babel`. Set the margins in the [style](style.md#page) and the language with `lang` instead. |
| `LaTeX compilation failed` | There is no further information. One cause is a document without any text, for example because this version hides all of it. |
| `LaTeX ran contained: it can read only the document's images and files from ctx.asset.` | A note that comes with every LaTeX error in Docker. It matters only if LaTeX code reads a file itself. |

## Docker

| Message | Cause and fix |
|---|---|
| `'docker' not found …` | Install [Docker](../start/install.md), or the programs that druckform needs without it. |
| `failed to connect to the docker API …` | Docker isn't running. Start it. |
| `'tectonic' not found …` | `--engine local` or `DRUCK_ENGINE=local` is set, but the program isn't installed. Leave it out to use Docker. |
| `no matching manifest for linux/arm64 …` | This image exists only for amd64. Set `DRUCK_DOCKER_PLATFORM=linux/amd64`. |

[Docker](docker.md) explains when druckform uses it.

## No message, but the PDF is wrong

| What you see | Cause and fix |
|---|---|
| `??` in place of a number | `:ref` names a figure that doesn't exist, or one without `caption`. |
| A symbol or an emoji is missing | The font doesn't have it. Choose [another font](style.md#fonts), or leave the symbol out. |
| An option has no effect | Its name is misspelled. `druck lint` doesn't report this. |
| A part is missing | It is internal, a draft or a todo. The line `Profile: …` in the output says which version you made. |
