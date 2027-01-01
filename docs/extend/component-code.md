---
title: Components in TypeScript
description: Write components with conditions, calculations, images, data from the document and npm packages.
---

In TypeScript, a component can decide what it prints, calculate, load images and read data from the start of the document. If you only want to put values into LaTeX code, [YAML](first-component.md) is enough.

This recipe box prints "1 person" or "4 people" and shows a level if the document gives one. Create it in a [project](../design/projects.md):

```bash
mkdir cafe
cd cafe
touch druckform.yaml
druck new component --name recipe --accepts-children
```

Replace the content of `components/recipe.ts`:

```ts
import { type Component, raw, Tex, z } from "@druckform/core";

export const schema = z.object({
  title: z.string(),
  servings: z.coerce.number().int().positive().default(2),
  level: z.enum(["easy", "hard"]).optional(),
  accent: z.string().default("accent"),
});

export const meta = {
  name: "recipe",
  description: "A recipe with its servings and its steps.",
  acceptsChildren: true,
  requiredTokens: ["accent"],
  example: ':::recipe{title="Porridge" servings=4}\nBoil the milk.\n:::',
};

export const render: Component<typeof schema> = (params, children, ctx) => {
  const people = params.servings === 1 ? "1 person" : `${params.servings} people`;
  const details = params.level ? `${people}, ${params.level}` : people;
  return Tex`\par\medskip
{\noindent\color{${raw(ctx.color(params.accent))}}\rule{\linewidth}{1pt}\par}
\noindent{\large\bfseries ${params.title}}\hfill ${details}\par\smallskip
\noindent\ignorespaces
${raw(children)}
\par\medskip`;
};
```

Use it in `recipes.md`:

```markdown
# Breakfast recipes

:::recipe{title="Porridge & apple" servings=4 level=easy}
Boil the milk, then stir in the oats.
:::

:::recipe{title="Iced coffee" servings=1 accent=warning}
Pour a double espresso over ice.
:::
```

Check the component and render the document:

```bash
druck doctor --template base
druck render recipes.md
```

You don't have to install anything for the import from `@druckform/core`. `druck preview-component` [renders the component on its own](first-component.md#preview-it).

## What the file exports

| Export | Required | Content |
|---|---|---|
| `schema` | yes | the options, as a [zod](https://zod.dev) object. `z` comes from `@druckform/core` or from `zod`. |
| `meta` | yes | name, description and form |
| `render` | yes | the function that returns the LaTeX code |
| `preamble` | no | LaTeX code for the start of the document, as a string |

The file name without `.ts` is the name that documents use. Write the same name in `meta`. Files ending in `.js` and `.mjs` work too.

### Fields of meta

| Field | Required | Content |
|---|---|---|
| `name` | yes | the name of the component |
| `description` | yes | a sentence for the list of components |
| `acceptsChildren` | yes | whether the component has content of its own |
| `form` | no | `"container"` for `:::recipe`, `"leaf"` for `::recipe`, `"inline"` for `:recipe[...]`. Without it, `"container"`. Write `"leaf" as const`, so that TypeScript keeps the exact value. |
| `requiredTokens` | no | the names of the style colours and lengths that the code uses |
| `ref` | no | the kind of reference that `ctx.label` writes |
| `example` | no | how to write the component |

## Options

A document always gives text. `z.coerce.number()` turns it into a number, and `z.enum` allows only the values you list. `druck lint` and `druck render` check the options before `render` runs, so the function gets only valid values. Give an option `.default(...)` or `.optional()` if the document may leave it out.

## Write safe LaTeX

Characters such as `&`, `%` and `_` have a meaning in LaTeX. Text from a document must not get there unchanged.

- ``Tex`...` `` makes every inserted value safe and returns the LaTeX code. You write backslashes once, not twice.
- `raw(...)` inserts something unchanged. Use it only for text that is LaTeX already: `children`, the results of `ctx.color`, `ctx.token`, `ctx.asset` and `ctx.label`, and your own code.
- `escapeTeX(...)` makes a single value safe outside ``Tex`...` ``.

`children` is the content of the component, already turned into LaTeX. An `inline` component stands in a sentence, so its code must not contain an empty line or start a paragraph.

`druck doctor` warns if the code inserts an option without these helpers:

```
[warning] recipe: interpolates params.* without escapeTeX/Tex — verify user input is escaped
```

## What ctx offers

The third argument of `render` gives access to the style and the document:

| Name | Result |
|---|---|
| `ctx.color("accent")` | the name of the colour in LaTeX, `druckAccent`, for `\color{...}` and mixtures such as `druckAccent!20` |
| `ctx.token("accent")` | the command `\druckAccent`, which switches to the colour. For a length, the command with its value. |
| `ctx.style` | all colours, fonts, lengths and page settings |
| `ctx.frontmatter` | the keys at the start of the document, as text |
| `ctx.frontmatterData` | the same keys with their lists and maps |
| `ctx.asset("icons/cup.svg")` | the path of a file or folder for LaTeX |
| `ctx.templateDir` | the folder that `ctx.asset` starts from |
| `ctx.label("grind")` | the label for `:ref[grind]{kind=...}`. Needs `ref` in `meta`. |
| `ctx.refTypes` | the values that `kind` of `:ref` can have |
| `ctx.resolveSection("#menu")` | the label of a heading, by its id or file, or `undefined` if there is none |
| `ctx.directiveContent` | for `inline` components, the text in the square brackets as written |
| `ctx.plainContext` | for `inline` components, `true` in headings, table headers, captions of tables and links |
| `ctx.profile`, `ctx.includeDrafts` | `"client"` or `"internal"`, and whether drafts are shown |
| `ctx.glossary` | the terms of the [glossary](#terms-of-the-glossary) that the document uses |
| `ctx.permissions` | [what the code may do](permissions.md#work-without-a-permission) |

List every colour and length the code uses in `requiredTokens`. `druck lint` then reports a style that lacks one:

```
[error] recipe: Missing required style token 'milk' (needed by component 'recipe')
```

## Images and data from the document

This component prints an icon and a list from the start of the document. Save it as `components/opening-hours.ts`, and an SVG file of your choice as `icons/cup.svg`:

```ts
import { type Component, raw, Tex, z } from "@druckform/core";

export const schema = z.object({});

export const meta = {
  name: "opening-hours",
  description: "The opening hours from the start of the document.",
  acceptsChildren: false,
  form: "leaf" as const,
  example: "::opening-hours",
};

export const render: Component<typeof schema> = (_params, _children, ctx) => {
  const hours = ctx.frontmatterData.hours;
  if (!Array.isArray(hours)) throw new Error("The frontmatter needs a list 'hours'.");
  const rows = hours.map((entry) => {
    if (typeof entry === "string" || Array.isArray(entry)) {
      throw new Error("Each entry of 'hours' needs 'day' and 'open'.");
    }
    return Tex`${String(entry.day)} & ${String(entry.open)} \\`;
  });
  const cup = ctx.asset("icons/cup.svg");
  return Tex`\par\noindent\includegraphics[height=1em]{${raw(cup)}}\enspace\textbf{Opening hours}\par
\noindent\begin{tabular}{@{}ll@{}}
${raw(rows.join("\n"))}
\end{tabular}\par`;
};
```

```markdown
---
title: The corner café
hours:
  - { day: Monday, open: closed }
  - { day: Tuesday to Sunday, open: "8:00 to 18:00" }
---

::opening-hours
```

An error that the code throws stops the render and appears as its message. `druck lint` doesn't run `render`, so it doesn't find such errors.

`ctx.asset` starts at the folder of the project. In a template or a kit it starts at that folder. Images can be SVG, PDF, PNG or JPEG. In Docker, LaTeX can read only the document's images and what `ctx.asset` returned, so don't build paths yourself. If a LaTeX file loads others, pass their folder: `ctx.asset("tex")`.

All values in `ctx.frontmatterData` are text, also numbers, dates and `true`. Keys without a value are missing.

## Refer to sections

`ctx.resolveSection` finds a heading. This component, `components/see.ts`, prints the number and the page of a section:

```ts
import { type Component, raw, Tex, z } from "@druckform/core";

export const schema = z.object({});

export const meta = {
  name: "see",
  description: "Number and page of a section, e.g. :see[#menu].",
  acceptsChildren: true,
  form: "inline" as const,
  example: ":see[#menu]",
};

export const render: Component<typeof schema> = (_params, children, ctx) => {
  const label = ctx.resolveSection(ctx.directiveContent ?? "");
  if (label === undefined) return children;
  return Tex`section \ref{${raw(label)}} on page \pageref{${raw(label)}}`;
};
```

With the heading `# Menu {#menu}`, `:see[#menu]` prints "section 1 on page 1".

## Terms of the glossary

`ctx.glossary` is for your own version of [`term` or `glossary`](../reference/components.md#term), which you [redraw in a template](override.md#redraw-a-component). It knows the terms that the document marks with `:term` and that the files of the [glossary](../write/glossary.md) explain. A component with another name doesn't count as a mark.

| Name | Result |
|---|---|
| `hasGlossary` | whether the document prints a `::glossary` |
| `entries` | the list of terms in alphabetical order |
| `keyOf(ctx.directiveContent, key)` | the name of the term: `key` if it is given, otherwise the marked words |
| `lookup("Lungo")` | one entry, or `undefined` |
| `use("Lungo", plain)` | records a use of the term. `first` in the result is `true` for the first one. If `label` is there, write it as `\label` at this place. Pass `ctx.plainContext ?? false` as `plain`. |
| `claimTargets()` | `true` for the first list in the document. Only this one may write the targets of the links. |

An entry has `key`, `definition`, `target` for `\hyperlink`, and `useLabel` for `\pageref` if the page of the first use is known.

## Code for the start of the document

`preamble` holds `\usepackage` and your own commands. Several components can have the same preamble, and druckform writes it once:

```ts
export const preamble = `\\usepackage{booktabs}
\\newcommand{\\cafeprice}[1]{\\textbf{#1}}`;
```

In a normal string, as here, write every backslash twice. Begin the names of your commands with a word of your own, such as `cafe`, so that they don't collide with others.

LaTeX can't start other programs. Packages that need this, such as `minted`, don't work.

## Use npm packages

Install a package in the project's folder:

```bash
npm init -y
npm install date-fns
```

Then import it. `components/opening-date.ts` writes out a date:

```ts
import { type Component, Tex, z } from "@druckform/core";
import { format } from "date-fns";

export const schema = z.object({ on: z.string() });

export const meta = {
  name: "opening-date",
  description: "A date written out, such as Saturday, 1 May 2027.",
  acceptsChildren: false,
  form: "inline" as const,
  example: ":opening-date{on=2027-05-01}",
};

export const render: Component<typeof schema> = (params) =>
  Tex`${format(new Date(`${params.on}T00:00`), "EEEE, d MMMM yyyy")}`;
```

`We open on :opening-date{on=2027-05-01}.` prints "We open on Saturday, 1 May 2027."

Packages and your own files have to be inside the project, or inside the kit for a component in a kit. You can also import JSON and `.txt` files:

```ts
import prices from "../data/prices.json";
```

That is the easiest way to use data from a file. To read files while the code runs, the component needs [a permission](permissions.md).

## Write tests

`render` is an ordinary function, so you can test it without druckform. Install the types and tell Node that the project uses modules:

```bash
npm install --save-dev @druckform/core
npm pkg set type=module
```

`tests/recipe.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { render, schema } from "../components/recipe.ts";

const ctx = { color: () => "druckAccent" } as never;

test("one person is not plural", () => {
  const params = schema.parse({ title: "Iced coffee", servings: "1" });
  assert.match(render(params, "Pour.", ctx), /1 person/);
});

test("the title is safe for LaTeX", () => {
  const params = schema.parse({ title: "Porridge & apple" });
  assert.match(render(params, "", ctx), /Porridge \\& apple/);
});
```

```bash
node --test
```

If a component reads the glossary, put `glossary: emptyGlossaryView()` into `ctx`. The function comes from `@druckform/core`.

This needs Node 22.18 or later. The installed package also lets your editor check the types and suggest names.

## Good to know

- `render` has to return its text directly. It can't be `async`.
- One call may take 30 seconds and use 512 MB of memory.
- Code in a kit [needs Node 26](../kits/use.md#kits-with-code-need-node-26) unless Docker renders the document. Code in a project runs on every supported version.
