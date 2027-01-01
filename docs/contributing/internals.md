# How druckform works inside

Notes for people who change druckform itself.

## Component syntax

The syntax follows the CommonMark proposal for generic directives, which micromark and remark-directive also implement. Keep documents free of syntax that only druckform knows, so that other tools with directive support can read them.

- An inline directive starts only when a letter follows the colon directly and `[content]` or `{attributes}` follows the name directly. The name matches `[A-Za-z][\w-]*`. That is why `10:30` and `localhost:8080` stay text.
- In `{...}`, the last `#id` wins and `.class` tokens are joined with a space. A key without a value is the string `"true"`.
- `:::raw{format=html}` is reserved. It prints nothing.

## Order of work

- `::include` is resolved before the profile is applied. A missing file or a cycle is therefore an error in every profile, and `druck lint` also checks hidden content.
- Hidden content is removed before diagrams and LaTeX, so it leaves no trace in the PDF or its table of contents.
- The engine removes `audience` and `draft` from the options before a component sees them.

## LaTeX

- `lang` loads babel with `shorthands=off`, so that characters such as `"` and `<` print as typed. Spanish uses `es-tabla` for "Tabla" instead of "Cuadro".
- The PDF properties are set before the template's preamble, so a template can override them with its own `\hypersetup`.
- Tables use `xltabular`. In a box, and on the first line of a list item, they use a form that doesn't break across pages.
