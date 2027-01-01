---
title: Several files
description: Split a long document into several Markdown files and render them as one PDF.
---

You can split a long document into one file for each chapter and render them as one PDF. A main file lists the chapters in order.

`handbook.md`:

```markdown
---
title: Café handbook
toc: true
---

::include[chapters/opening.md]

::include[chapters/recipes.md]
```

`chapters/opening.md`:

```markdown
# Opening the café

Switch on the machine first. The recipes are in
[the next chapter](recipes.md).
```

`chapters/recipes.md`:

```markdown
# Recipes

## Espresso

Grind 18 g of coffee.
```

Check and render the main file:

```bash
druck lint handbook.md
druck render handbook.md
```

This writes `handbook.pdf` with a table of contents and both chapters.

## Rules

- Write `::include[...]` on a line of its own.
- Every path starts at the folder of the file it is written in. This goes for includes, links, images, CSV files and code. In `chapters/recipes.md`, the image `images/cup.png` is the file `chapters/images/cup.png`.
- The frontmatter goes into the main file. druckform ignores frontmatter in the other files and warns about it.
- An included file can include others.
- Start each included file with a heading, and write a heading or another include after it. An include doesn't start a new paragraph, so plain text before and after its edges runs together.

`druck lint` names the file and the line of a problem, for example `chapters/recipes.md:5`.

## Adjust the heading levels

`shift` moves the headings of a file down, if they are written with `#`. With `shift=1`, `#` becomes `##`:

```markdown
# Recipes

::include[chapters/drinks.md]{shift=1}
```

This lets you write each file with `#` as its highest level and place it below a chapter of the main file.

## Obsidian embeds

If you write in Obsidian, you can use its embeds instead of `::include`:

```markdown
---
title: Café handbook
---

![[chapters/opening]]

![](chapters/recipes.md)
```

An embed must stand alone between empty lines. Embeds of a single heading, `![[file#heading]]`, don't work and print as text.
