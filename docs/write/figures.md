---
title: Figures
description: Place images in a document, give them captions and numbers, and set their size.
---

You can place an image in the text, or make it a figure with a caption and a number that the text refers to.

```markdown
# The room

Figure :ref[plan] shows where the kitchen and the seats are.

:::figure{caption="Floor plan of the café" id=plan}
![Floor plan](images/floor-plan.png)
:::
```

The path starts at the folder of the Markdown file. Keep images in the document's folder or in a folder below it. Use PNG, JPEG or PDF files. Convert other formats such as SVG and WebP first, because `druck render` stops at them. It also stops if an image is missing, which `druck lint` doesn't notice.

## Options

| Option | Required | Meaning |
|---|---|---|
| `caption` | yes | The text below the figure. Markdown in it prints as typed. |
| `id` | no | A name for the figure, used in `:ref[...]` |

`:ref[plan]` prints only the number, so write the word "Figure" yourself. If no figure has this id, `??` appears in the PDF. `druck lint` doesn't warn about it, so search the finished PDF for `??`.

## Image size

An image prints at its own size. druckform shrinks it if it is wider than the text or higher than 82 % of the text area.

To make an image smaller, set its greatest height in quotation marks after the path. `0.3` is 30 % of the text area. The image keeps its proportions:

```markdown
![Floor plan](images/floor-plan.png "maxheight=0.3")
```

## Images without a caption

Without `:::figure`, an image stays exactly where you write it. It has no number, and it starts at the left edge of the text.

## Where figures appear

A figure goes to the nearest place where it fits, often the top of the same or the next page. The text continues around it, so refer to the figure by number instead of writing "below". A figure never moves past the next `#` heading.

## Figures between two paragraphs

A figure doesn't end a paragraph. If there is a paragraph directly before it and another directly after it, the two print as one. To keep them apart, add the `:::raw` block from this example after the figure. It contains the LaTeX command for a new paragraph.

```markdown
We open the kitchen in May.

:::figure{caption="Floor plan of the café"}
![Floor plan](images/floor-plan.png)
:::

:::raw{format=latex}
\par
:::

The seats follow in June.
```

Next to a heading, a list or a table you don't need it.

## Several images in one figure

```markdown
:::figure{caption="The room before and after" id=before-after}
![Before](images/before.png "maxheight=0.15") ![After](images/after.png "maxheight=0.15")
:::
```

A figure can hold other content too, such as a [diagram](diagrams.md) or a table. [Charts](charts.md) have a caption option of their own and don't need `:::figure`.

## List all figures

`::list-of-figures` on a line of its own prints a list of all figures, including charts with a caption, with page numbers.
