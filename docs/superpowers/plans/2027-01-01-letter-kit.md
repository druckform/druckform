# Letter kit implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Letters for German window envelopes as the kit `@druckform/letter-kit`, whose letterhead a company redraws without touching the page layout.

**Architecture:** druckform gets a component form `part`: rendered once per document and handed to the page layout. The kit has one template with a TypeScript page layout that reads every measurement from a table of formats. Positions are set with LaTeX kernel hooks and measured in the finished PDF.

**Tech stack:** TypeScript, zod, vitest, Tectonic; `pdftotext -bbox` and `pdftoppm` in tests. No additional LaTeX package.

**Spec:** `docs/superpowers/specs/2027-01-01-letter-kit-design.md`. It is the authority; tables and values there are not repeated here.

## Global constraints

- druckform work: branch `layout-parts` from `main` (after PR #73 is merged), created with `--no-track`. Kit work: new local repository `../druckform-letter-kit`, branch `main`, no remote.
- Nobody pushes, publishes, merges or creates repositories. Those are steps of the owner.
- The kit lists `"versions": ["0.9"]` and asks for no permissions.
- Node 26 for everything in the kit; pnpm 9.13.2 in druckform; `npx pnpm@9.13.2 biome check .` exits 0 before every commit there.
- Tests and manual renders use a temporary `DRUCKFORM_HOME`, never `~/.druckform`. No command contains `druck approve`. Nobody reads `~/.npmrc` or prints environment variables.
- Names, addresses and companies are invented. No client context anywhere.
- Texts for users: for readers who don't know druckform, present behaviour, no history, no em or en dashes, sentence case, checked with the humanizer skill. "druckform" in lower case.
- Stage files by explicit path; never `docs/comments.md` or `.superpowers/`.

## Review focus

Inputs that a person will use and that are easy to get wrong. Each has a test in the task named.

1. `&`, `%`, `#`, `_` and umlauts in every key: printed as written (task 6).
2. Blank lines at the end of a block text, Windows line ends, and `to: Jane Miller` on one line: no empty line in the window, same position (task 6).
3. `info` lines with `https://…` or a time such as `10:30`: not split, because only a colon followed by a space separates a label (task 6).
4. A first page that is almost full, with a footnote or a table at its end, above a three-line footer: nothing overlaps (task 7).
5. A letter without any key, and one whose text starts with a heading or a table: renders, text starts at the same height (tasks 6 and 7).

## Order and pull requests

| Group | Tasks | Where |
|---|---|---|
| Layout parts | 1 to 3 | druckform, one pull request, minor changeset |
| Kit | 4 to 9 | `druckform-letter-kit` |
| Release | 10 | owner, with prepared commands |

After that, task 11 of `2027-01-01-website.md` starts. Its letter sample needs druckform 0.9.0 in the repository, because the kit refuses 0.8.

---

### Task 1: The form `part`

**Files (packages/druckform):**
- Modify: `src/sdk/types.ts` (`ComponentMeta.form`, `ComponentsContract.form`), `src/component/declarative.ts`, `src/component/typescript.ts`, `src/sandbox/process.ts`, `src/commands/lint.ts`, `src/latex/composer.ts:300`, `src/latex/inline-directive.ts`, `src/commands/preview-component.ts`, `src/kit/loader.ts` or the place where kit and project components are loaded
- Create: `src/component/part.ts`
- Test: `tests/unit/layout-part.test.ts`, `tests/integration/layout-part.test.ts`

**Interfaces:**
- Produces: `type ComponentForm = "inline" | "leaf" | "container" | "part"`, exported from `@druckform/core`
- Produces: `isPart(def: ComponentDef): boolean` and `assertValidPart(def: ComponentDef, sourcePath: string): void` in `src/component/part.ts`

- [ ] **Step 1: Write failing tests**

```ts
it("loads form: part from YAML and from TypeScript", …);        // def.meta.form === "part"
it("rejects a part with params", …);                            // /part of the page layout .* no options/
it("rejects a part that takes content", …);                     // slots.children / acceptsChildren: true
it("rejects a part in a kit's components", …);                  // names kit and component
it("rejects a part in a project's components folder", …);       // names file and component
it("accepts a part in a template of a kit", …);
it.each([":::letterhead\nx\n:::", "::letterhead", "a :letterhead[x] b"])(
  "lint and render reject %s in a document", …);                // one error, with file and line:
// "'letterhead' is a part of the page layout and can't be used in the text"
it("druck components lists a part with form 'part'", …);
it("preview-component refuses a part", …);                      // same contract as for 'document'
```

- [ ] **Step 2:** Run `npx vitest run tests/unit/layout-part.test.ts tests/integration/layout-part.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. `assertValidPart` runs in all three loaders (YAML, in-process TypeScript, restricted process), so that a part behaves the same in kits and bundled templates. The check in documents happens in lint and in the composer, before a component's `render` runs.
- [ ] **Step 4:** Run the tests, then `pnpm turbo typecheck` and the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat: component form for parts of the page layout`

### Task 2: Parts reach the page layout

**Files (packages/druckform):**
- Modify: `src/latex/composer.ts:135-210`, `src/sdk/types.ts` (`DocumentLayout`), `src/component/declarative.ts`, `src/component/typescript.ts`, `src/sandbox/child.ts`, `src/component/part.ts`
- Test: `tests/unit/layout-part-compose.test.ts`, extend `tests/integration/sandbox-equivalence.test.ts`

**Interfaces:**
- Produces: `DocumentLayout.parts: Record<string, string>`; the slot `{{part.<name>}}` in a YAML `document`
- Produces: `guardParts(element: DocumentLayout): DocumentLayout` in `src/component/part.ts`. Reading a part that doesn't exist throws `The page layout uses the part 'x', but the template has no such part.` It is applied where `render` is called, in the process of the component, because a guard doesn't survive the way into a restricted process.

- [ ] **Step 1: Write failing tests**

```ts
it("passes every part to a TypeScript layout as element.parts", …);
it("fills {{part.letterhead}} in a YAML layout with raw LaTeX", …);
it("renders a part with the frontmatter, defaults applied", …);
it("gives a part ctx.asset for files of its own template", …);   // part in child template, layout in parent
it("a child template redraws one part and inherits the layout", …);
it("puts the preamble of a part into componentPreamble", …);
it("fails when a layout uses an unknown part", …);               // YAML, TypeScript, restricted process
it("fails when a part contains DRUCKFORM_BODY", …);              // names the part
it("renders each part once", …);
it("reports a LaTeX error in the page layout as 'document', not 'unknown'", …);
it("base renders byte for byte as before", …);                   // existing snapshots unchanged
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement: parts render after the component preambles are collected and before the shell, each with `ctxFor(entry)`. Lines of the shell in the source map get the component name `document` and no source line.
- [ ] **Step 4:** Run the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat: page layouts place parts that templates redraw`

### Task 3: doctor, documentation, changeset

**Files:**
- Modify: `packages/druckform/src/commands/doctor.ts:90-235`, `docs/design/page-layout.md`, `docs/extend/first-component.md` or `docs/extend/override.md` (one pointer), `docs/reference/commands.md`, `docs/reference/errors.md`, `docs/design/templates.md` (`druck doctor`), `claude-plugin/skills/druckform-authoring/SKILL.md`
- Create: `.changeset/layout-parts.md` (`"@druckform/core": minor`)
- Test: extend `packages/druckform/tests/integration/doctor.test.ts`

**Interfaces:**
- Consumes: `isPart`, `guardParts`, `DocumentLayout.parts`

- [ ] **Step 1: Write failing tests**

```ts
it("reports a layout that uses an unknown part", …);
it("reports a part of the checked template that the layout doesn't place", …);
// "the page layout 'document' doesn't place the part 'letterhaed'; it places: letterfooter, letterhead"
it("says nothing about an inherited part that a new layout doesn't place", …);
it("gives the layout the template's defaults and sample text for required keys", …);
it("reports a part redrawn with another form", …);
it("accepts {{part.x}} as a slot of document only", …);
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. To see which parts a layout places, `doctor` fills each part with a unique marker and looks for it in the output. The layout is rendered once.
- [ ] **Step 4:** Write the docs. `page-layout.md` gets a section "Parts that other templates can change" with one complete example: a layout in one template and a letterhead in a template that extends it. Render that example. Add the new messages to `errors.md`.
- [ ] **Step 5:** Run root build, tests and biome; in `site/` `pnpm test` and `pnpm build:pages`. Expected: PASS, links ok.
- [ ] **Step 6: Commit** `feat: doctor checks layout parts` and `docs: parts of the page layout`

---

### Task 4: The kit's repository and its test tools

**Files (`../druckform-letter-kit`):**
- Create: `package.json`, `kit.yaml`, `LICENSE`, `.gitignore`, `vitest.config.ts`, `tsconfig.json`, `templates/default/template.yaml`, `templates/default/components/document.ts`, `tests/helpers/render.ts`, `tests/helpers/measure.ts`, `tests/smoke.test.ts`, `scripts/use-local-druckform.sh`

**Interfaces:**
- Produces: `renderLetter(markdown: string, opts?: { extraFormats?: string; template?: string }): Promise<{ ok: true; pdf: string } | { ok: false; message: string }>`. It copies the kit into a temporary project and runs the CLI named by `DRUCK_BIN`.
- Produces: `words(pdf, page?)` → `{ text, x, y, right, bottom }[]` in mm from the top left; `marks(pdf, page?)` → vertical positions in mm of short lines at the left edge; `pageCount(pdf)`

- [ ] **Step 1:** `package.json` after the model of `../druckform-consulting-kit`: name `@druckform/letter-kit`, version `1.0.0`, MIT, `files` `["kit.yaml", "templates", "README.md", "LICENSE"]`, `druckform: { versions: ["0.9"], permissions: {} }`, dev dependency `@druckform/core` `^0.9.0`.
- [ ] **Step 2:** `scripts/use-local-druckform.sh <druckform folder>` packs a build in a temporary copy whose `package.json` says `0.9.0`, installs it with `npm install --no-save --no-package-lock`, and prints the `DRUCK_BIN` line to use. It changes nothing in the druckform folder. The script stays in the repository and takes the version as its second argument.
- [ ] **Step 3:** `template.yaml`: `extends: base`, every key of the spec under `frontmatter` with default `""`, `format` with `din-b`, `marks` with `"true"`. `document.ts` is a stub that prints the text.
- [ ] **Step 4:** Smoke test: a one-line letter renders, `words` finds its text at a plausible place, a measured test line at 105 mm is found within 0.5 mm. Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: kit skeleton and tools that measure a PDF`

### Task 5: Formats, page and marks

**Files:**
- Create: `templates/default/formats.ts`, `templates/default/layout.ts`
- Modify: `templates/default/components/document.ts`
- Test: `tests/formats.test.ts`

**Interfaces:**
- Produces:

```ts
/** All lengths in mm, positions from the top left corner of the page. */
export interface LetterFormat {
  paper: { width: number; height: number };
  /** Text area of following pages; left and right hold for all pages. */
  margins: { left: number; right: number; top: number; bottom: number };
  letterheadHeight: number;
  address: {
    left: number; top: number; width: number; height: number;
    /** Where its text starts. */
    textLeft: number;
    /** Zone for return address and postal note; the recipient starts below it. */
    upperHeight: number;
    maxNoteLines: number;
    maxLines: number;
    returnAddress: boolean;
  };
  info: { left: number; top: number; width: number };
  /** From the lower end of address field and information block to the subject. */
  subjectGap: number;
  footer: { bottom: number; maxHeight: number };
  foldMarks: number[];
  holeMark?: number;
}
export const FORMATS: Record<string, LetterFormat>; // "din-a", "din-b"
```

- Produces: `letterLayout(format: LetterFormat, letter: LetterKeys, element: DocumentLayout): string` in `layout.ts`

- [ ] **Step 1: Write failing tests**, for `din-a` and `din-b` with the values of the spec's table, tolerance 0.5 mm: fold and hole marks; no marks with `marks: false`; marks on the first page only; left and right edge of a long paragraph; top and bottom of the text on page 2; `format: din-c` fails with `format: 'din-c' is not available. Choose din-a or din-b.`; `marks: no thanks` fails and names `marks`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Positions: `\AddToHookNext{shipout/background}` with `\put(x mm, -y mm)`, whose origin is the top left corner. Page: `\geometry{…}` for following pages; the first page starts lower through `\vspace*` and ends earlier through `\enlargethispage`. Marks start 3.5 mm from the left edge; fold marks are 5 mm long and the hole mark 7 mm, 0.2 mm thick.
- [ ] **Step 4:** Run. Expected: PASS. **Step 5: Commit** `feat: German letter formats with fold marks`

### Task 6: Address, information block, subject

**Files:**
- Create: `templates/default/keys.ts`
- Modify: `templates/default/layout.ts`
- Test: `tests/keys.test.ts`, `tests/address.test.ts`

**Interfaces:**
- Produces:

```ts
export interface LetterKeys {
  to: string[]; from: string[]; postalNote: string[];
  info: Array<{ label?: string; value: string }>;
  subject: string;
  /** Columns, each with its lines. */
  footer: string[][];
  format: string; marks: boolean;
}
export function readKeys(fm: Record<string, string>): LetterKeys; // throws with the key's name
```

- [ ] **Step 1: Write failing tests** for `readKeys`: review focus 2 and 3, footer columns split at blank lines, 5 columns fail, 7 lines in `to` and 4 in `postal-note` fail with `to: 7 lines, but the address field has room for 6.`
- [ ] **Step 2: Write failing tests** on the PDF for both formats: first line of `to` starts at 25 mm and below 44.7 or 62.7 mm, all six lines end above 72 or 90 mm; postal note and return address are in the upper zone; information block at 125 mm, from 32 or 50 mm; subject 8.46 mm below the lower of the two, also with an information block of 14 lines; PDF title is the subject (`pdfinfo`); review focus 1 and 5.
- [ ] **Step 3: Write failing tests** for what doesn't fit: an address line wider than the field fails and names `to` and the line; a long `from` is printed smaller, and one that doesn't fit at 6 pt fails and names `from`.
- [ ] **Step 4:** Run. Expected: FAIL.
- [ ] **Step 5:** Implement. Recipient 10 pt with 12 pt line distance, return address 8 pt with ` · ` between the lines, labels 8 pt above values of 10 pt. Width is measured with `\settowidth` and reported with `\errmessage{to: …}`, which reaches the user as the render's message.
- [ ] **Step 6:** Run. Expected: PASS. **Step 7: Commit** `feat: address field, information block and subject`

### Task 7: Letterhead, footer, following pages, signature

**Files:**
- Create: `templates/default/components/letterhead.ts`, `letterfooter.ts`, `letterstyle.component.yaml`, `signature.component.yaml`
- Modify: `templates/default/layout.ts`
- Test: `tests/parts.test.ts`, `tests/pages.test.ts`

**Interfaces:**
- Consumes: `element.parts.letterhead`, `.letterfooter`, `.letterstyle` (task 2)
- Produces: the three parts and the leaf component `::signature`

- [ ] **Step 1: Write failing tests**
  - Sender right aligned at 190 mm, above the address field; the first line bold. Without `from` nothing is printed.
  - Footer in 1 to 4 columns, its lower edge at 287 mm; the text ends above it (review focus 4).
  - A letterhead of 60 mm fails: `letterhead: 60 mm high, but it has only 45 mm.` Same for the footer with 30 mm.
  - One page: no page number. Three pages: "1 / 3", "2 / 3", "3 / 3" at the bottom right, also on the first page above or beside the footer without overlap; pages 2 and 3 show the first line of `to` at the top and neither letterhead nor footer.
  - `::signature` leaves three lines (11 pt text with 13.6 pt line distance); closing and name stay on one page when the page is full before them.
  - The font is sans serif (`pdffonts`), also with Docker; a style with `fonts.main` and a `letterstyle` with `\setmainfont` both replace it.
  - Headings without numbers; `watermark` with `--profile internal`; `title` and `cover` change nothing.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Font: `\setmainfont{lmsans10-regular.otf}` with the bold and oblique files by name, before the style's fonts take effect, and only if the style sets no `main`. `letterstyle` comes after it. Number of pages through a label at the end of the document.
- [ ] **Step 4:** Look at the PDFs of a private letter, a business letter and a letter of three pages as images, and compare them with the sketch in the spec. Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat: letterhead, footer, following pages and signature`

### Task 8: Proof that it can be extended

**Files:**
- Create: `tests/fixtures/company/` (a project template with the three parts, a logo as SVG, its own font and colours), `tests/fixtures/us-letter.ts` (a made-up format)
- Test: `tests/company.test.ts`, `tests/extend.test.ts`

- [ ] **Step 1: Write failing tests**
  - The same Markdown with the neutral and the company template: every word of address, return address, information block and subject at the same position, within 0.1 mm where the font is the same size, otherwise the first word's left edge and baseline within 0.5 mm.
  - `druck doctor --template company` is clean. The company template contains no file named `document`.
  - Made-up format: paper 215.9 by 279.4, address field on the right at 120, information block on the left at 25, one fold mark at 93, no hole mark, no return address. Letter renders, positions within 0.5 mm.
  - `grep` test: `layout.ts` and the components contain none of the numbers 27, 44.7, 45, 62.7, 105, 125, 148.5, 210 and none of the words `din`, `DIN`.
- [ ] **Step 2:** Run. Expected: FAIL for what is still fixed in the layout.
- [ ] **Step 3:** Move what is left into the format. Run. Expected: PASS.
- [ ] **Step 4: Commit** `test: company letterhead and a made-up format`

### Task 9: README, example, workflows

**Files:**
- Create: `README.md`, `example.md`, `CHANGELOG.md`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/dependabot.yml`

- [ ] **Step 1:** `example.md` is the letter of the spec. `druck kit check` and `druck kit pack` pass.
- [ ] **Step 2:** README, in this order: a picture of the letter, install, the first letter, the table of keys, sending by email (`marks: false`), your own letterhead (a template with three small files, complete and rendered once), what happens when something doesn't fit, printing (100%, no scaling) and the fold, which keys have no effect. For people who contribute: how to add a format, and that its positions are tested.
- [ ] **Step 3:** Workflows after the model of the consulting kit, only with druckform from npm. CI matrix `["0.9"]`. Release on tag `v*`, checks first, trusted publishing.
- [ ] **Step 4:** Follow the README literally in an empty folder, with the local build. actionlint on the workflows.
- [ ] **Step 5: Commit** `docs: README and example` and `ci: tests and release`

### Task 10: Release (owner, prepared by the agent)

- [ ] **Step 1 (agent):** Render two letters for the envelope test, `din-a` and `din-b`, and write down what to check: print at 100%, measure 105 mm to the first fold mark, fold, put the letter into a window envelope, push it to each side. The whole address and the return address stay visible, and nothing else does.
- [ ] **Step 2 (owner):** The test. If something is hidden, correct the format and repeat.
- [ ] **Step 3 (owner):** Publish a consulting kit that lists 0.9, then druckform 0.9.0, as in `.github/workflows/README.md`.
- [ ] **Step 4 (agent):** In the kit: install druckform 0.9.0 from npm, write the lock file, run all checks with the published Docker image too. `scripts/use-local-druckform.sh` stays, for tests with a druckform that isn't on npm. Commit `chore: use the released druckform`.
- [ ] **Step 5 (owner):** Create `druckform/letter-kit` on GitHub, push, publish 1.0.0 by hand, set up the trusted publisher.
- [ ] **Step 6 (agent):** Update "Release order" in druckform's `.github/workflows/README.md`: the letter kit exists. Then start task 11 of the website plan.
