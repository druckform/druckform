---
title: Error messages
description: Messages of druck lint, druck render and druck doctor, with their cause and how to fix them.
---

Search this page for a part of the message. In the tables, `…` stands for names and numbers from your document.

A message starts with its kind and its place:

```
[error] table menu.md:12: widths has 3 values but the table has 2 columns
```

This one is about the table in line 12 of `menu.md`. `[error]` has to be fixed. `[warning]` means that the PDF is made, but something in it is probably not what you want. Messages without a line are about the beginning of the document or the project.

The commands of `druck kit` have more messages, which say what to do. They aren't listed here.

## Start and project

| Message | Cause and fix |
|---|---|
| `Document not found: …` | The path is wrong. It starts at the folder you are in. |
| `… is a folder, not a document` | Name the Markdown file in it. |
| ``Name the document, e.g. `druck render offer.md`.`` | The command needs a file. |
| `Name the document once: …`, `Give --… only once.` | The document or an option stands in the command twice. |
| `… cannot be read: …` | druckform has no right to read the file. Check its permissions. |
| `Cannot write …` | The folder of the PDF is write protected, or the PDF is open in a program that locks it. |
| `The PDF would replace the document …` | `--out` names the document. Choose a name that ends in `.pdf`. |
| `… is a folder. Name a PDF file with --out.` | Add the name of the file to the path. |
| `Template not found: '…'` | The name is wrong, or the template is in another project. `druck templates` lists those you can use. If the list contains `undefined`, a `template.yaml` lacks the key `name`. |
| `'template' in the document's frontmatter must be the name of a template.` | Write a single name: `template: report`. |
| `…druckform.yaml: unknown key '…'. Allowed: …` | The file takes only the keys in the message. |
| `… must contain keys such as …`, `'template' must be the name of a template.`, `'style' must be the path of a style file.` | `druckform.yaml` needs a name or a path in this place. |
| `… is not valid YAML: …` | A mistake in the file that the message names. Often a colon or a quotation mark is missing. |
| `… is a file, but must be a folder.` | `templates` and `components` in a project are folders. |
| `Invalid engine '…'. Use local \| docker \| auto.` | `DRUCK_ENGINE` has another value. |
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
| `'…' is a part of the page layout and can't be used in the text` | Only the page layout of the template prints it, such as a letterhead. Delete the line from the document. |
| `Missing required style token '…' (needed by component '…')` | The component uses a colour, a font or a length that the style lacks. Add it to the [style](style.md). `fontMain` and `fontMono` stand for `fonts.main` and `fonts.mono`. |
| `Unknown colour token '…'; defined colours: …` | The style has no colour of this name. Use one from the list, or add it. |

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
| `code needs src="file"` | Name the file: `::code{src="scripts/prices.py"}`. |
| `unknown language '…'; the code is printed without colours` | A typing mistake, or a language without colours. |
| `unknown attribute '…' (known: highlight, numbers, start)` | Code blocks take only these three. |
| `'…' is not a list of line numbers and ranges (e.g. 3,5-7)` | Write `highlight` with numbers, commas and hyphens only. |
| `'…' is not a line range (e.g. 10-40, 10- or -20)` | `lines` takes a single range. |
| `cannot tell the language of '…' from its name; set lang=` | Add `lang`, for example `lang=nginx`. Until then the code prints without colours. |
| `start must be a whole number of 1 or more` | `start` is the number of the first line. |
| `highlight: line … is outside the code (lines …)` | Lines count from `start`, and with `::code` from the beginning of the file. |
| `lines: … is outside the file …` | The file is shorter than that. |
| `numbers must be true or false` | Write `numbers`, `numbers=true` or `numbers=false`. |

## Charts

| Message | Cause and fix |
|---|---|
| `type must be one of …` | Use a type from the message. |
| `chart body must be exactly one Markdown table or one csv code block` | Remove other text from the block. |
| `chart has both src and a body; use one` | Remove `src` or the data in the block. |
| `chart has no data: …`, `chart has no data rows`, `CSV has no header line` | The chart needs a header and at least one row. |
| `no column '…' (columns: …)` | `x`, `y` and similar options need the exact heading of a column. |
| `'…' is not a number …`, `'…' is too large` | Write only the number, and the unit in `unit`. If the data has a decimal comma, set `numberformat=comma`. |
| `… empty cell …` | This type needs a value in every row. |
| `row … has … fields, the header has …` | A row of the CSV data has too many or too few values. Put values with a comma in quotation marks. |
| `unterminated quoted field` | A quotation mark in the CSV data has no partner. |
| `cannot read '…'` | `src` starts at the folder of the Markdown file. |
| `colors: no colour token '…' in the style` | `colors` takes names from the [style](style.md#colours), not values such as `#FF0000`. |
| `id needs a caption …` | Only charts with a caption have a number. |
| `chart with its own caption inside a figure: remove one caption` | The chart is a figure already. Remove `caption` or the `:::figure`. |
| `a pie chart needs exactly one value column …` | Choose the column with `y`. |
| `a … chart cannot show negative values …` | Use a bar chart. |
| `a … chart needs at least one value column` | The data has only the column with the names. Add a column with numbers. |
| `…: the series has no values` | The column named in the message is empty. Fill it in or remove it. |
| `…: the pie values add up to 0` | A pie needs at least one value above 0. |
| `a radar chart needs at least 3 rows …` | Add rows, or use a bar chart. |
| `a waterfall cannot start with a total row` | The first row is the start value. Give it another name. |
| `a risk matrix needs a likelihood column …` | Name the columns with `likelihood` and `impact`, or use the [words](components.md#chart) for your language. |
| `a risk matrix needs a column with the risk names` | Add a column with a short text for each risk. |
| `… has … entries; levels is …` | `likelihood-labels` and `impact-labels` need one name for each level. |
| `legend must be one of …`, `x-axis must be …`, `levels must be …`, `… must be a number …` | The option takes only the values in the message. |
| `… is not a whole number from 1 to …` | Likelihood and impact are numbers up to `levels`. |
| `show-data table has … rows …` | In a figure, the table can't continue on the next page. Leave out `caption` or `show-data`. |

## Glossary and changelog

| Message | Cause and fix |
|---|---|
| `glossary file not found: …` | The path starts at the folder of the document. |
| `glossary must be a file path or a list of file paths` | Write `glossary: terms.yaml` or `glossary: [terms.yaml, more.yaml]`. |
| `glossary file cannot be read: …` | The path names a folder, or druckform has no right to read the file. |
| `glossary file … is not valid YAML: …` | Put explanations that contain a colon in quotation marks. |
| `glossary file … must map each term to its definition`, `glossary term '…' in … must have a text definition` | Write one line for each term: `Lungo: A long espresso.` |
| `::glossary is used but the frontmatter names no glossary files` | Add `glossary: terms.yaml` at the start of the document. |
| `::glossary is used but no defined terms are used` | The list is empty. Mark words with `:term[…]`. |
| `term '…' has no glossary definition …` | Add the word to the file, or name the entry with `key`. |
| `term has an empty key` | `:term[]` contains no word. |
| `glossary term '…' in … overrides …` | Two files define the word. The later file counts. |
| `::glossary is used more than once …` | Words link to the first list. Remove the other one. |
| `::changelog is used but the frontmatter has no changelog entries` | Add [`changelog`](../write/glossary.md#changelog) at the start of the document. |
| `::changelog is used but the changelog list is empty` | Add an entry, or remove `::changelog`. |
| `changelog must be a list of entries` | Every entry starts with a hyphen: `- version: "1.0"`. |
| `changelog entry … has no '…'` | Every entry needs `version` and `change`. |
| `changelog entry … has unknown key '…'` | A typing mistake. |
| `changelog entry … must be a map with version and change` | Write `- version: "1.0"` and below it `change: …`. |
| `changelog entry …: '…' must be text` | Put the value in quotation marks. Only `author` can be a list. |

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
| `diagrams.mermaid.themeVariablesRef: the theme file '…' is not valid: …` | The file has to contain JSON: names and values in quotation marks. |

## Kits

| Message | Cause and fix |
|---|---|
| `Kit '…' is listed in … but not installed.` | Run `druck kit install`. |
| `Kit '…' is not available. …` | The project doesn't have this kit. Add it with [`druck kit add`](commands.md#druck-kit-add). |
| `A 'use' entry needs 'kit' …`, `Unknown key '…' in the 'use' entry …`, `The prefix '…' for kit '…' is not valid …` | Write `use: [consulting]`, or `use: [{ kit: consulting, prefix: audit }]`. |
| `Kit '…' is listed twice in 'use' with different prefixes` | Keep one of the two entries. |
| `Kits '…' and '…' both define …`, `… both declare the reference type …` | The kits have a component or a reference of the same name. Give one a [prefix](../kits/use.md#prefixes). |
| `Kits '…' and '…' declare the frontmatter field '…' differently …` | These two kits don't work in one document. |
| `The token '…' is … in kit '…' and … in kit '…'`, `… have the same LaTeX name` | Two kits set the same colour or length. The first kit in `use` wins. Set the value in your style to choose another. |
| `The prefix '…' for kit '…' turns '…' into '…' …` | With this prefix, a component of the kit gets a name that is taken. Choose another prefix. |
| `… contains code and needs Node 26 or later …` | Update Node, or render with `--engine docker`. |
| `Kit '…' supports druckform …, not …` | Install a version of the kit that was made for your druckform. |
| `Kit '…' lists druckform … but not …; it may still work.` | The kit wasn't tested with your version. Look at the PDF. |
| `The LaTeX packages of your kits are not prepared for Docker …` | The render downloads them each time. `druck kit install` prepares them once. |
| `The kit … is installed from outside druckform. Its LaTeX is not contained …` | A note for renders without Docker: the kit's LaTeX code can read and write your files. |
| `… but kit '…' is not active. Add it to 'use' …` | The template builds on a component of this kit. Add the kit to `use` in the document. |

`kits` in `druckform.yaml` and the file `druckform.lock` are written by `druck kit`. If a message says that one of them is wrong, such as `lockfileVersion … is not supported`, restore the file, or remove the kit and add it again.

## Permissions

| Message | Cause and fix |
|---|---|
| `… ask for permissions that are not approved …`, `Kit '…' from … wants to: …, which you have not approved.` | The code of the project or a kit wants to do more than usual. Read [What asks for your approval](../kits/use.md#what-asks-for-your-approval). |
| `Permissions not approved; nothing was rendered.` | You answered the question with no. |
| `… The component needs the permission '…'. …`, `Kit '…' does not declare …` | A component does something it didn't ask for. If it is yours, see [Permissions](../extend/permissions.md). Otherwise tell its author. |
| `unknown key 'permissions.…'`, `'permissions.…' must be …` | See [the permissions](../extend/permissions.md#the-permissions) and their values. |
| `… is not a valid approvals file: …` | `approvals.yaml` in [druckform's folder](environment.md#in-your-home-folder) is damaged. Delete it and approve again. |

## Templates and your own components

These messages are for people who write templates, components or kits.

| Message | Cause and fix |
|---|---|
| `Template '…' must extend 'base' …` | Add `extends: base` to `template.yaml`. |
| `Template '…' cannot remove '…': it is a component of 'base'.`, `… cannot remove built-in block component …` | Only components of your own templates can be set to `null`. [Redraw](../extend/override.md#redraw-a-component) this one instead. |
| `… uses the reserved 'block:' namespace for unknown component …` | Only the [seven elements](../extend/override.md#markdown-elements) have such names. Choose a name without `block:`. |
| `Component '…' extends unknown parent '…'`, `… extends '…', which is not defined in template …` | The component after `extends` doesn't exist, or it stands further down in the file. Move it up. |
| `Circular template inheritance detected: …`, `Alias cycle: …` | Two templates or components extend each other. Remove `extends` from one. |
| `Template not found: …` without quotation marks | `extends` names a template that doesn't exist. |
| `Template name 'base' in …` | Choose another name for your template. |
| `… declares the frontmatter field 'use' …` | `use` belongs to druckform. Rename the field. |
| `The project component '…' has the name of a component of …` | Rename it. To change the original, [redraw it in a template](../extend/override.md#redraw-a-component). |
| `The project component '…' uses a name that is reserved by druckform.` | See [Reserved names](../extend/first-component.md#reserved-names). |
| `… declares the reference type '…', which druckform uses itself`, `… as does the active kit …` | Choose another word for `ref`. |
| `Template '…' has its own entry for '…', which is a component of the active kit …`, `Template '…' cannot remove '…': it is a component of the active kit …` | Put the change [under `overrides`](../extend/override.md#components-of-kits). |
| `'overrides' …`, `the override for kit '…', component '…' …` | The message says what is wrong with the entry. [Components of kits](../extend/override.md#components-of-kits) shows a correct one. |
| `Kit '…' cannot define '…' …`, `Kit '…' cannot set the token …`, `Kit '…' cannot declare the frontmatter field …` | `base` or druckform has this name already. Choose another one in the kit. |
| `Kit '…', kit.yaml: …`, `Kit '…', …: 'druckform.…' must be …`, `Kit '…' does not say which druckform versions it supports …`, `Kit folder … has no package.json …` | The message names the key and the value it needs. See [Create a kit](../kits/create.md). |
| `… has no component '…'. Check the name in the kit's components.`, `Template '…' overrides '…', but kit … has no component '…'.` | The component of the kit has another name. `druck components --template base --use …` lists them. |
| `Kit '…' exists twice …`, `Kit '…' provides the template '…', but … already has that name.` | Remove or rename one of the two. |
| `… has no reference type …`, `it does not declare a reference type …` | `ctx.label` and `{{label}}` need [`ref`](../extend/first-component.md#refer-to-a-component) in the component. |
| `component file … is not valid YAML`, `'name' must be text` | A mistake in a `.component.yaml` file. Look at the indentation below `emits`. |
| `The 'document' component must include the body marker …` | The page layout of the template has no place for the text. Add [`{{body}}`](../design/page-layout.md#header-and-footer), or `DRUCKFORM_BODY` in TypeScript. |
| `The page layout uses the part '…', but the template has no such part. …` | `{{part.…}}` or `element.parts.…` in the page layout names a [part](../design/page-layout.md#parts-that-other-templates-can-change) that doesn't exist. Often one of the two names is misspelled, or `form: part` is missing in the file of the part. |
| `the page layout 'document' can't be rendered: …` | From `druck doctor`. The code of the page layout fails. The rest of the message says why. If it needs a key in a certain form, such as a date, let it also work when the key is missing. |
| `the page layout 'document' doesn't place the part '…'; it places: …` | From `druck doctor`. Your template has a part that never prints. Use one of the names in the message, or add `{{part.…}}` to your own page layout. If the layout places the part only under a condition, [place it in all cases](../design/page-layout.md#parts-that-other-templates-can-change). |
| `… the original component accepts: form '…' instead of '…'` | From `druck doctor`. Your version of a component or part needs the same `form` as the original. |
| `Component … is a part of the page layout and can have no options. …`, `… and can have no content. …`, `'…' is a part of the page layout and has no options. …` | The message names what to remove. |
| `The part '…' must return text …`, `The part '…' must not contain DRUCKFORM_BODY …` | `render` of a part returns LaTeX code, or `""` to print nothing. Only the page layout has the place for the text. |
| `… is a part of the page layout, which belongs to …` | A project or a kit has a component with `form: part`. Move the file into the `components` folder of a template. |
| `'…' is a part of the page layout; …` | `druck preview-component` can't show a part on its own. Render a document. |
| `the 'chart' component must be a TypeScript component that accepts chart data` | Your own `chart` has to follow [Charts](../extend/override.md#charts). |
| `Cannot read component file …`, `ENOENT: no such file or directory, open '….component.yaml'` | The file after `source` doesn't exist. The path starts at the folder of `template.yaml` or `kit.yaml`. |
| `Unknown component file extension: …` | Components end in `.ts`, `.js`, `.mjs`, `.yaml` or `.yml`. |
| `Component … must export schema, meta, and render` | The file lacks one of the [three exports](../extend/component-code.md#what-the-file-exports). |
| `… cannot be loaded: …` | The code of the component fails at the start. The rest of the message says why. |
| `Cannot resolve package "…" …`, `Package "…" is not installed inside …`, `Import "…" leaves …`, `… is not inside …` | [npm packages and files](../extend/component-code.md#use-npm-packages) have to be in the folder of the project or the kit. |
| `… did not finish within 30 s; …` | `render` took too long, for example in an endless loop. |
| `The process for … ended …: it ran out of memory (the limit is 512 MB)` | The component uses too much data. |
| `The process for … ended …` and another reason | The code ended its own process, for example with `process.exit`. |
| `The component failed without a message`, `… gave an answer that cannot be sent …` | `render` has to return text. Let it throw an `Error` with a message. |
| `Template asset not found: '…' (looked in …)` | The path for `ctx.asset` starts at the folder in the message. |
| `Asset ref must be relative …`, `Asset ref escapes assets root …` | The path has to lead to a file inside this folder, without `..`. |

## Images and diagrams

These messages come from `druck render`. `druck lint` doesn't look at images and diagrams.

| Message | Cause and fix |
|---|---|
| `Unable to load picture or PDF file '…'` | The file doesn't exist. The path starts at the folder of the document, or at the folder after `--assets`. The message appears also for images in a format other than PNG, JPG and PDF. |
| `mermaid rendering failed: …` | A mistake in the diagram. The first lines show the place with `---^`. The number of the line doesn't match your document. |
| `… conversion failed …`, `Cannot convert SVG asset '…' …` | An SVG file can't be turned into a PDF. Open it in a browser to see if it is damaged. Without Docker, `rsvg-convert` may be missing. |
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
| `LaTeX could not be contained: …` | The container can't limit what LaTeX reads. Docker needs [Linux 5.13 or later with Landlock](docker.md#the-image). |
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
