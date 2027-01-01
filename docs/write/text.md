---
title: Text and links
description: Format text, structure a document with headings and lists, and link to other sections, files and web pages.
---

You write text in ordinary Markdown. druckform numbers the headings, and you can refer to a section by its number or link to it.

````markdown
---
title: Café handbook
author: Ada Example
---

# Opening the café

The first person in the building switches on the
**espresso machine**. It needs *20 minutes* to heat up.
Section :ref[prices]{kind=section} explains the prices.

1. Switch on the machine.
2. Fill the grinder.
3. Put out the sign.

Ask the [supplier](https://example.com) for new beans
when only two bags are left.

## Before the first guest

- [x] Milk in the fridge
- [ ] Cake in the display

# Prices {#prices}

All prices include tax. Put the price list next to the till
with the other things from
[the morning list](#before-the-first-guest).
````

## Format text

| You write | You get |
|---|---|
| `**bold**` | **bold** |
| `*italic*` | *italic* |
| `~~struck~~` | ~~struck~~ |
| `` `code` `` | `code` |
| `\` at the end of a line | a line break |
| an empty line | a new paragraph |
| `> text` | an indented quotation |
| `---` on a line of its own, with empty lines around it | a horizontal line |
| `word:footnote[The note.]` | a footnote |

A single line break in the Markdown file doesn't show in the PDF. To add a footnote, use `:footnote[...]` as in the table. Markdown footnotes such as `[^1]` and HTML tags print as plain text.

## Headings

`#` starts a chapter, `##` a section below it, and so on down to `######`. The first three levels are numbered. From the fourth level on, headings have no number, and the text after them starts on the same line.

The document's title doesn't need a heading. Write it as [`title` in the frontmatter](language-and-metadata.md).

## Lists

Start the lines with `-` for bullets or with `1.`, `2.` for numbers. Indent a line to nest it. `- [ ]` and `- [x]` print as an empty and a ticked box.

## Links

| You write | The link goes to |
|---|---|
| `[text](https://example.com)` | a web page |
| `[text](mailto:ada@example.com)` | an email address |
| `[text](#prices)` | a heading in the same file |
| `[text](prices.md)` | the first heading of another file of the document |
| `[text](prices.md#drinks)` | a heading in that file |

Web addresses in the text become links without any markup. Links look like the text around them, and a click in the PDF follows them. To link to another Markdown file, [include it in the document](several-files.md) first.

### Name the target

Every heading has an id made from its text: lower case, spaces as hyphens, no punctuation. `## Open points (May)` has the id `open-points-may`. If two headings in a file have the same text, the second one gets `-1` at the end.

An id of your own stays the same when you reword the heading. Write it in braces after the text. It doesn't print:

```markdown
# Prices for drinks and cake {#prices}
```

### Refer to a section by number

`:ref[prices]{kind=section}` prints the number of the section, such as `2`. Add `show=title` to print its title instead, for example for a heading without a number.

```markdown
See section :ref[prices]{kind=section},
:ref[prices]{kind=section show=title}.

# Prices {#prices}

An espresso costs 2.20 euros.
```

For a section in another file, write `:ref[prices.md#drinks]{kind=section}`.

### Add page numbers for print

With `xref-page: true` in the frontmatter, every link inside the document is followed by its page, for example "the morning list (p. 1)".

### Find broken links

`druck lint` warns about a link whose target doesn't exist, for example `unknown anchor: #prizes`. In the PDF the link prints as plain text.

## Special characters

Type curly quotation marks, “like this”. Straight double quotes print as two closing marks.

`--` prints as a short dash and `---` inside a sentence as a long one. Accented letters, currency signs and most punctuation print as you type them. Emoji and some symbols, such as `≥`, are missing from the standard font and leave a gap in the PDF without a warning.

A colon followed directly by a word and a bracket starts a [component](components.md). To print it as text, put a backslash in front: `\:name[text]`. Times and addresses such as `10:30` and `localhost:8080` need no backslash.

## Leave a comment in the file

Text between `<!--` and `-->` doesn't appear in the PDF. For open points that you want to see in a draft, use [todos](profiles.md#todos).
