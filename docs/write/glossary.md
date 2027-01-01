---
title: Glossary and changelog
description: Explain terms in a glossary that the text links to, and print a table of the document's versions.
---

You can collect the terms of a document in a glossary and print its history as a table.

## Glossary

Write the terms and their explanations in a file, for example `glossary.yaml`:

```yaml
Barista: The person who makes the coffee
Crema: The light foam on top of an espresso
Portafilter: The handle with the basket for the ground coffee
```

Name the file in the frontmatter, mark the terms in the text with `:term`, and place the list with `::glossary`:

```markdown
---
title: Café handbook
glossary: glossary.yaml
---

# Make an espresso

The :term[barista]{key=Barista} fills the :term[Portafilter]
and locks it in. A good :term[Crema] is golden brown.

# Glossary

::glossary
```

The list is in alphabetical order. It contains only terms that the text uses, so one file can serve several documents. Each term in the text links to its entry, and its first use prints in italics.

- If the text differs from the entry, name the entry with `key`, as for "barista" above. Upper and lower case count as different.
- `::glossary{pages=true}` adds the page of each term's first use. The page follows the explanation after a comma, so leave out the full stop at the end of your explanations.
- The heading above the list is yours. `::glossary` doesn't print one.
- Explanations are plain text. Put one in quotation marks if it contains a colon followed by a space.
- `:term` works in normal text. It doesn't work in options such as the caption of a figure.

`druck lint` warns about a term without an explanation. The term prints as normal text.

To use several files, write a list: `glossary: [glossary.yaml, machines.yaml]`. If a term is in both, the later file counts. The paths start at the folder of the document.

## Changelog

Write the versions in the frontmatter and place the table with `::changelog`:

```markdown
---
title: Café handbook
changelog:
  - version: "1.1"
    date: 2027-03-01
    change: "New opening hours: we open on Sunday"
    author: Ada Example
  - version: "1.0"
    date: 2027-01-15
    change: First version
    author: Ben Sample
---

# Versions

::changelog
```

The table lists the versions in the order you write them.

| Field | Required | Meaning |
|---|---|---|
| `version` | yes | Number or name of the version |
| `change` | yes | What changed, as plain text |
| `date` | no | The date, printed as you write it |
| `author` | no | One name, or a list such as `[Ada Example, Ben Sample]`. The column appears only if an entry has an author. |

Put a change in quotation marks if it contains a colon followed by a space, or a `#`. Otherwise YAML reads the text wrongly or cuts it off.

The column headings follow the [language of the document](language-and-metadata.md#language). To change one, name it: `::changelog{change="What is new"}`. The options are `version`, `date`, `change` and `author`.
