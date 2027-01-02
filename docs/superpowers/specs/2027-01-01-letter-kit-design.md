# Letter kit: design

**Status:** Approved 2027-01-01.

Two pieces of work: an addition to druckform called **layout parts**, and the kit
`@druckform/letter-kit` in its own repository, `druckform/letter-kit`.

## Intent

People write letters with druckform: private ones and business letters. They print them, fold them
and put them into a German window envelope, or send the PDF by email. A company puts its own
letterhead on the letter without having to know anything about address positions.

The website needs the kit for its fourth sample: one letter, rendered from the same Markdown in a
neutral and in a druckform design.

## Goals

- The kit defines the layout of a letter, not its content. Something is an element of its own only if
  the layout treats it differently from the text, for example by its position.
- The address is visible in the window of a German envelope, and the fold marks are in the right place.
- A company template changes letterhead, footer, fonts and colours. It can't move the address by
  accident.
- Adding the layout of another country means adding data and tests to the kit. Letters
  written before look the same afterwards.

## Non-goals

- Layouts for other countries. The first version has the two German ones.
- Mail merge, invoices, e-post services, labels and envelopes.
- An image of a signature. The letter leaves space for signing by hand.
- A company template that brings its own country layout. Those belong in the kit.

## Anti-goals

- Checking or supplying what belongs into a correct letter, such as a salutation, a date or a closing.
- A letter that looks right on the screen but has part of its address hidden in the window.
- A company template that has to be changed when the kit gets a new field.
- German rules baked into code that other countries would have to work around.

## Approaches

**How a company changes the letterhead.** Chosen: **druckform gets layout parts.** A page layout can
name parts, such as the letterhead, that other templates redraw one by one.

- Kit only: each company writes a whole page layout and calls commands of the kit. No change to
  druckform, but a forgotten command loses the address, and every new field of the kit has to be
  added to every company template.
- Settings for logo and colours only: a kit can read files of the project only with a permission that
  every user has to approve, so a logo or own fonts would cost each of them a question.

**Scope of the first version.** Chosen: **German window envelopes, made to be extended.** PDF by
email alone would need no positions. Several countries at once would multiply the tests before
anyone has asked for a second one.

## Part 1: layout parts in druckform

A **part** is a component that only the page layout can place.

```yaml
# templates/acme/components/letterhead.component.yaml
name: letterhead
form: part
description: "Name and address of the sender, top right."
params: {}
emits: |
  \raggedleft\textbf{Acme}\par {{fm.email}}\par
```

- `form: part` joins `inline`, `leaf` and `container`, in YAML and in TypeScript (`meta.form`).
- A part has no options and no content. It can use the frontmatter, the style and, in TypeScript,
  `ctx.asset` with files of its own template.
- druckform renders every part once per document, before the page layout, and passes the results on.
  A TypeScript layout reads `element.parts.letterhead`, a YAML layout writes `{{part.letterhead}}`.
- A template redraws a part like any component: a file with the same name. The layout that places the
  part stays inherited.
- `preamble` works as in other components.
- A layout places its parts always, also when one prints nothing. A part decides itself whether it
  prints something.

Errors and checks:

| Case | Result |
|---|---|
| A document contains `:::letterhead` | error in lint and render: this is a part of the page layout and can't be used in the text |
| A layout names a part that the template doesn't have | error in render and `doctor` that names both |
| A part that the layout never places, for example with a typing mistake in its name | error in `doctor`, because its author would otherwise see no effect and no message. Only parts that the checked template defines or redraws itself count, not inherited ones. |
| A part with options or content, or a part outside a template (project or kit components) | error when the component is loaded |
| A part redrawn with another `form` | error in `doctor`, as for other components |
| `druck preview-component` with a part | the same kind of refusal as for `document` today |

`doctor` renders the layout to check it. For this it applies the default values of the template and
puts sample text into required keys, as a real document would have them. A layout that rejects the
sample text, for example because it expects a date, is rendered with the default values only. If that
fails too, `doctor` reports its error. A part that the template doesn't have is reported in both cases.

Templates without parts behave as before. The docs pages on page layout, components and the command
reference, and the skill `druckform-authoring`, describe parts. This is a minor version, 0.9.

## Part 2: the kit

### A letter

```markdown
---
template: "@druckform/letter-kit"
from: |
  Corner Café
  Market Street 4
  10115 Berlin
to: |
  Jane Miller
  Garden Road 12
  20095 Hamburg
info: |
  Your reference: Spring fair
  Date: 4 January 2027
subject: Your order for the spring fair
---

Dear Ms Miller,

thank you for your order. We deliver on 1 May at 7:00.

Kind regards

::signature

Corner Café
```

The names are invented. Salutation, closing, name and a list of enclosures are ordinary text.

### Elements with a place of their own

All keys are at the start of the document and none is required. A key that is missing prints nothing.
A template of a company or a person can give a key a default value under `frontmatter`.

| Key | Prints |
|---|---|
| `to` | the recipient in the lower zone of the address field, at most 6 lines |
| `from` | the sender in the letterhead, and in one small line above the recipient |
| `postal-note` | a note above the recipient, such as "Einschreiben", at most 3 lines |
| `info` | the information block on the right. In a line with a colon and a space, the part before the first one is the label. Other lines are printed as written, such as "Berlin, 4 January 2027". |
| `subject` | bold, with its own distance to address and text. Also the title of the PDF. |
| `footer` | text at the bottom of the first page, such as bank and register entry. Blank lines separate columns, at most 4. |
| `format` | `din-b` (default) or `din-a` |
| `marks` | `false` leaves out fold and hole marks, for letters sent by email |

`to`, `from`, `postal-note`, `info` and `footer` are block texts (`|`), because default values in
templates can only be text. Every key has an empty default. Otherwise a YAML part would print the name
of a missing key.

`::signature` is the one component of the kit. It leaves three empty lines for signing by hand and keeps
the paragraph before and after it on the same page. It belongs to the template, so documents need no
`use:`.

The kit prints no words of its own and so needs no translations. `lang` works as in every document.
`watermark` works as in `base`. `title`, `subtitle`, `cover` and `toc` have no effect in a letter, and
the README says so.

### Look of the neutral template

```
┌──────────────────────────────────────────────┐
│                                  Corner Café │  letterhead
│                              Market Street 4 │
│                                 10115 Berlin │
│                                              │
│  Corner Café · Market Street 4 · 10115 …     │  return address, 8 pt
│  Jane Miller                Your reference   │
│  Garden Road 12             Spring fair      │
│  20095 Hamburg              Date             │
│                             4 January 2027   │
-  Your order for the spring fair              │  fold mark at the left edge
│                                              │
│  Dear Ms Miller,                             │
│  thank you for your order. …                 │
-                                              │  hole mark
│  Kind regards                                │
│                                              │
│  Corner Café                                 │
-                                              │  fold mark
│  footer in up to 4 columns                   │
└──────────────────────────────────────────────┘
```

Black on white, in a sans serif font that works with Docker and with local tools, unless the style or
`letterstyle` sets another. druckform's own default has serifs. 11 pt text, 8 to 9 pt for labels and footer.
Following pages have no letterhead. They show the first line of `to` at the top. If a letter has more
than one page, each shows its number and the number of pages at the bottom right, as "2 / 3".
Headings in the text have no numbers. All components of `base` work in a letter, such as tables.

### Measurements

All in mm from the top left corner of an A4 page.

| | `din-a` | `din-b` |
|---|---|---|
| Height of the letterhead | 27 | 45 |
| Address field: left, top, width, height | 20, 27, 85, 45 | 20, 45, 85, 45 |
| Upper zone for return address and postal note, lower zone for the recipient | 17.7 and 27.3 | 17.7 and 27.3 |
| Information block: left, top, width | 125, 32, 75 | 125, 50, 75 |
| Fold marks | 87 and 192 | 105 and 210 |
| Hole mark | 148.5 | 148.5 |
| Margins left and right | 25 and 20 | 25 and 20 |
| Footer of the first page: distance from the lower edge, greatest height | 10, 30 | 10, 30 |
| Following pages: top of the text, lower margin | 30, 25 | 30, 25 |

Text in the address field starts at 25, in line with the text. The subject starts 8.46 below the
address field or the information block, whichever ends lower. Two empty lines follow the subject.
Paragraphs are one empty line apart, and `::signature` leaves three.

Sources: address field, fold marks and return address from the KOMA-Script class option files
`DIN` and `DINmtext`; zones, information block and empty lines from din-5008-richtlinien.de and
Wikipedia. The standard itself was not available. The last two rows are our choice. The hole mark is the middle of the page. The 8.46
for the subject is two lines of 12 pt.

### Country layouts as data

One file in the kit holds a table with a row per format. A row has everything that differs between
countries:

- paper size and margins, also of following pages
- height of the letterhead and greatest height of the footer
- position and size of the address field, its zones and the most lines in each
- position of the information block, which may also be on the left
- fold marks and hole mark, each optional
- whether the return address is printed in the window

The page layout reads only this row and contains no German measurement. To prove it, the tests contain a made-up format on US letter paper with the address on
the right and no hole mark, and render a letter with it. It isn't part of the published kit.

A released format never changes its positions in a way that moves the address, except to correct a
mistake.

### Parts that a company can redraw

| Part | Space | Neutral version |
|---|---|---|
| `letterhead` | from the top of the page to the address field, as wide as the text | sender, right aligned |
| `letterfooter` | bottom of the first page, as wide as the text | `footer` in columns |
| `letterstyle` | not printed: LaTeX before the text, for fonts and links | empty |

The footer is as high as its content, and the text of the first page ends above it. A letterhead or
footer that is higher than its space stops the render with a message that names the part and both
heights. Colours come from the style of the company template, as everywhere.

The druckform version on the website has these three parts, its fonts and its colours, and no page
layout of its own.

### When something doesn't fit

The render stops with a message that names the key, and prints no PDF:

- `to` has more than 6 lines or `postal-note` more than 3
- a line of the address is wider than the field
- the return address doesn't fit into one line at 6 pt (it is printed at 8 pt and shrinks down to 6)
- an unknown `format`, or a value other than `true` and `false` for `marks`

`druck lint` can't report these, because only the render measures the text.

## Constraints

- The kit's page layout is TypeScript. It needs no permissions. Its users need what other kits with
  code need: Node 26 or Docker.
- The kit works with druckform 0.9 and later versions it lists, not with 0.8.
- LaTeX packages that the Docker image doesn't contain are listed in `package.json`.
- Names, addresses and companies in examples are invented.
- Repository set up like `druckform/consulting-kit`: MIT license, tests against a packed druckform.
- Texts for users follow the rules of the website: for readers who don't know druckform, no history.

## Tests

- Positions are measured in the PDF, for both formats: address, return address, information block and
  subject with `pdftotext -bbox`, fold and hole marks in the page image. Tolerance 0.5 mm.
- The address is at the same position with the neutral template and with a template that redraws all
  three parts.
- One letter of each kind: private with `to` and `from` only; business with all keys; no keys at all;
  three pages long; `marks: false`; a closing that would end up alone at the bottom of a page.
- Each message under "When something doesn't fit".
- The made-up format.
- By hand before 1.0.0: print `din-b` and `din-a` at 100%, fold them and look at the address in a window
  envelope, also with the letter pushed to each side.

## Order of work

1. Merge the website branch.
2. Layout parts in druckform.
3. The kit, tested against a packed build of step 2. druckform refuses kits that don't list its version,
   so this build gets the version 0.9.0 in its `package.json`.
4. Release druckform 0.9.0 in the order of `.github/workflows/README.md`, with a consulting kit that
   lists 0.9 first. Then publish the letter kit 1.0.0, so that its CI can install druckform from npm.
   Steps of the owner: create the repository, publish the kit by hand the first time and set up
   trusted publishing for it, print the letters for the envelope test.
5. The letter sample and the launch of the website (task 11 of its plan).

## Left to the builder

- How the LaTeX places the fields, and how it measures whether something fits.
- Names of files and types inside the kit, and how parts travel to restricted processes.
- Exact wording of messages.

## Done when

- The example letter renders with `din-b` and passes the envelope test.
- A company template with three small files renders the same letter in its own design.
- `druck kit check` passes, and the kit's README leads from installation to the first letter.
