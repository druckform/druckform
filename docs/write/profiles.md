---
title: Drafts and profiles
description: Keep internal notes, todos and drafts in a document and leave them out of the version you send.
---

You can keep internal notes, todos and unfinished parts in the same file as the finished text. druckform leaves them out of the version for your readers.

```markdown
---
title: Offer for the spring fair
---

# Offer

We bring a coffee cart and serve up to
:todo[confirm the number]{who=ada} 300 guests.

| Item        | Price |
|-------------|------:|
| Coffee cart |   450 |
| Two people  |   380 |

:::internal
We can go down to 750 in total.
:::

# Delivery

We arrive at 7:00 and need one power outlet.
```

Render it for yourself with everything in it:

```bash
druck render offer.md --profile internal
```

Render it for the reader, without the todo and the internal block:

```bash
druck render offer.md
```

Both commands write `offer.pdf`. To keep both versions, name one with [`--out offer-internal.pdf`](../reference/commands.md#druck-render).

## The two profiles

| Content | `client` (default) | `internal` |
|---|---|---|
| normal text | shown | shown |
| `:::internal` blocks | hidden | shown |
| todos | hidden | shown |
| drafts | hidden, unless you turn them on | hidden, unless you turn them on |
| content with `audience=client` | shown | hidden |

To choose the profile for a document, write `profile: internal` in its frontmatter. The option `--profile` takes priority. `druck render` and `druck lint` print the profile they use:

```
Profile: client (default) · drafts: hidden
```

Check this line before you send a PDF.

## Hide a component

Every component takes the option `audience`. This callout appears only in the internal version:

```markdown
:::note{title="Margin" audience=internal}
We earn 20 % on this offer.
:::
```

`audience=internal` also works on `::include` to hide a whole file, and on components in a sentence.

## Where to place hidden parts

`:::internal` and `:::draft` don't start a new paragraph. Without a break, their text joins the paragraph before or after them. Put a heading, a list or a table directly before the block, and another one directly after it. At the end of the document, nothing has to follow.

If you need a note next to a paragraph, use a callout with `audience=internal`. Its text always stays separate:

```markdown
# Price

:::note{title="Margin" audience=internal}
We earn 20 % on this offer.
:::

The price includes the coffee and the cups.
```

Don't put a hidden part between two paragraphs. In the version without it, the two paragraphs become one.

## Todos

`:todo[text]` marks an open point, and `who` names the person. In the internal version it prints as a yellow box. `::todo-summary` on a line of its own prints a list of all todos with their pages.

In the client version `druck lint` reports every todo as an error and names the line where the paragraph starts:

```
[error] todo offer.md:7: open todo: confirm the number (ada)
```

`druck render` still writes the PDF and shows the same message as a warning. So run `druck lint` before you send a document. Warnings, such as a link without a target, count as errors with `--strict`:

```bash
druck lint offer.md --profile client --strict
```

With `--allow-todos`, lint accepts open todos.

## Drafts

Put a part that isn't finished in a `:::draft` block. It stays hidden until you ask for it:

```markdown
# Extras

:::draft{note="Ask Ben for the price"}
We can also bring cake for 50 guests.
:::
```

```bash
druck render offer.md --profile internal --include-drafts
```

`--include-drafts` works for both versions. Always combine it with `--profile internal`, or the draft ends up in the PDF for your readers. The same happens with `drafts: true` in the frontmatter, which turns drafts on for every render of the document. For the client version, `druck render` only warns about it, while `druck lint` reports an error:

```
[error] draft offer.md:3: draft content rendered in the client profile
```

The `note` is for you. It prints as a todo in the internal version. To mark a single component as a draft, add `draft` to its options: `:::note{title="Cake" draft}`.

## Watermark

`watermark: DRAFT` in the frontmatter prints the word across every page of the internal version. The client version has no watermark.
