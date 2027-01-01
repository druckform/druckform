# druckform.dev: website design

**Status:** Draft 2027-01-01, waiting for approval.

## Intent

druckform has no website. Someone who hears about it finds a README and no picture of what it
produces. druckform.dev shows first-time visitors finished PDFs and gets them to install
druckform. It is also where users read the documentation.

## Goals

- A first-time visitor sees a real druckform PDF without scrolling and finds the install commands
  on the same page.
- Visitors can open four sample documents, read the Markdown behind each one and download both.
- Users find the documentation as short, searchable pages.
- There is one copy of the documentation, in this repository.
- Running costs are the yearly domain renewal.

## Non-goals

- The letter kit. It gets its own design and repository (`druckform/letter-kit`). This design says
  only what the site needs from it.
- An online editor or rendering in the browser.
- Translations (the site is in English), a blog, documentation for several versions, a dark theme.
- A comparison page with other tools.
- A public kit with the druckform brand.

## Anti-goals

- A sample that druckform did not render.
- Text that only makes sense to someone who knows the project's history.
- Explaining in words what a sample already shows.
- Documentation on the site for features that are not on npm yet.

## Constraints

- The domain druckform.dev is registered at Cloudflare and uses its nameservers.
- The site is static files only. That keeps it in Cloudflare's free plan (20,000 files per
  deployment, 25 MiB per file).
- The look follows the design guideline of 2026-12-18, summarised under "Look".
- Sample content is invented. No real company, person or client document appears in it.

## Approaches

**Site generator.** Chosen: **Astro with Starlight.** The home and sample pages are free-form;
Starlight adds the docs menu and a search that runs in the browser.

- VitePress handles links between `.md` files itself and can run in the docs folder. Its stable
  version (1.6.4) uses Vite 5 and 2.0 is in alpha, so a migration would follow soon.
- A generator of our own would fit every wish, but menu, search and upkeep would be ours.

**Repositories.** Chosen: **the site lives in this repository**, the letter kit in its own. A
feature and its documentation change in one pull request, and the samples are rendered by the
version they describe. The branded letter template lives with the samples, as a readable example
of how to brand a kit.

**Home page.** Chosen: **few words, samples first.** A longer page with command steps, a component
table, style settings and advice on other tools was considered. That content goes into the docs.

## Site map

```
/                     Home
/samples              The four samples
/samples/<name>       security-audit, quarterly-report, technical-manual, letter
/docs/...             Documentation
/legal                Legal notice and privacy
404
```

The header has the logo and three links: Samples, Docs, GitHub.

## Home page

```
logo                                  Samples  Docs  GitHub
-----------------------------------------------------------
Markdown in.                              +--------------+
Typeset PDF out.                          | page of the  |
                                          | security     |
Claude writes the document. druckform     | audit        |
sets it in your company's design.         |              |
                                          |              |
[Install]  [See samples]                  +--------------+
                                            Open the PDF
-----------------------------------------------------------
One letter, two designs
Same text, different template.
[ neutral letter ]      [ druckform letter ]
-----------------------------------------------------------
Samples
[ audit ]  [ report ]  [ manual ]  [ letter ]
-----------------------------------------------------------
Install                                   (dark section)
Needs Node.js 22.13 or later and Docker.

Command line    npm install -g @druckform/core
Claude Code     /plugin marketplace add druckform/druckform
                /plugin install druckform@druckform

Claude Code needs both. Without Claude, the command line is enough.
-----------------------------------------------------------
MIT license   GitHub   npm   Legal
```

This is all the text on the page. "Install" in the hero jumps to the install section. Each command
has a copy button. The samples show a page image and a name.

On a phone the hero page image follows the buttons, the two letters stay side by side, and the
samples are in two columns.

## Samples

| Sample | Shows | Components from |
|---|---|---|
| Security audit | findings with severity, summary | `base`, consulting kit |
| Quarterly report | cover page, charts, tables | `base` |
| Technical manual | code, diagrams, glossary | `base` |
| Letter | address, fold marks, letterhead | letter kit |

All four use the druckform brand. The letter is also rendered with the kit's neutral template,
from the same Markdown file, for the comparison on the home page.

**A sample page** shows the title, images of all pages, the full Markdown source with a copy
button, and links to the PDF, the Markdown file and the sample's folder on GitHub. If the sample
needs a kit, the install command for the kit is shown.

`/samples` shows the four samples with their name and one line on what each contains.

### The samples project

`site/samples/` is a normal druckform project: `druckform.yaml`, `druckform.lock`, one Markdown
file per sample and two templates.

- `templates/druckform` extends `base`. It holds the brand's page layout.
- `templates/druckform-letter` extends the letter kit's template and holds the brand's letterhead.

Both bring the Archivo font files as template assets, because the Docker image does not have the
font. The document shell loads them with `ctx.asset("fonts")`, as the extending guide describes.
LaTeX needs fixed font files for each weight and width, so they are generated from the variable
font. Font licenses (SIL OFL) are kept next to the files.

Page layout of the `druckform` template:

| Element | Value |
|---|---|
| Page | A4, 25 mm margins |
| Accent line | 16 x 1.4 mm, cyan, at the top of the text area of the first page |
| Title | Archivo 112 % width, 800, 26 pt, line height 1.08, 6 mm below the accent line |
| Subtitle | Archivo 400, 10 pt, `#4D4A4B`, 2 mm gap |
| Body | Archivo 400, 10.5 pt, line height 1.55 |
| Subheading | Archivo 700, 11 pt, 8 mm above |
| Finding | 0.6 mm magenta frame, padding 4 x 5 mm, label 8 pt / 600 in `#B0005F`, title 13 pt / 700 |
| Footer | 8 pt, `#4D4A4B`, 12 mm from the bottom edge, confidentiality left, page number right |

The finding is redrawn through the template's `overrides` for the consulting kit.

### What the site needs from the letter kit

- It is on npm as `@druckform/letter-kit`.
- Its template can be extended by a project template that changes letterhead, fonts and colours and
  keeps the address position and fold marks.
- The same Markdown renders with the kit's template and with the extending one.

Extending a kit's template from a project is the basis for this. It is tested first, before the
letter kit is designed in detail.

## Documentation

The long guides are split into pages by what a reader wants to do. The source stays in `docs/`.

| Section | Pages | Comes from |
|---|---|---|
| Get started | Install; your first document; use with Claude Code | README |
| Write | Text and links; tables; figures; diagrams; charts; code; callouts and other components; glossary and changelog; several files; drafts and profiles; language and metadata | `authoring.md` |
| Design | Styles; templates; page layout; projects | both guides |
| Kits | Use kits; the consulting kit; create a kit; company plugins | README, both guides |
| Extend | Your own component; component code; override components; permissions | `extending-druckform.md`, README |
| Reference | Commands; components; style settings; Docker; environment variables; errors | all |

- `authoring.md`, `extending-druckform.md` and `examples-gallery.md` are replaced by these pages.
  Content that explains how druckform works inside goes to a contributor file in the repository
  and is not on the site.
- `migrating-to-directive-syntax.md` and `docs/superpowers/` are not published.
- The README is cut to what druckform is, how to install it, and links to the site. Development
  sections stay.
- Skills, tests and code that name the old files are updated. The test that compares examples in
  the docs with the components keeps doing so for the new pages. Skills link to druckform.dev.
- A link to a missing page or heading fails the build.

**Reading the docs folder.** Starlight documents only its own content folder as a source. The
first step is a test whether it can read `docs/`. If it can't without workarounds, the pages move
to `site/src/content/docs/`.

## Writing rules

These apply to the site, the docs pages and the samples.

- Write for someone who has never seen druckform. Describe what it does today. Words such as
  "no longer", "as before" or "used to" belong in the changelog.
- Every page goes through the humanizer skill. After that, a second read checks the text and the
  structure: does a new reader need this, and is it in the place they would look?
- Every command and example on the site has been run as it is shown.
- The name is always lower case: druckform. Headings are in sentence case.

## Look

| Use | Value |
|---|---|
| Cyan / magenta / yellow | `#00A0E3` / `#E5007E` / `#FFDD00` |
| Text and dark areas / paper | `#231F20` / `#FFFFFF` |
| Text secondary / quiet / on dark | `#3A3738` / `#4D4A4B` / `#BDB9BA` |
| Lines / shaded sections | `#D6D3D4` / `#F2F1F1` |
| H1 | Archivo 125 % width, 900, 78 px, line height 0.98, letter spacing -2 px |
| H2 / H3 | Archivo 125 %, 800, 40 px (1.05) / 22 px |
| Lead / text / button | Archivo 400 20 px (1.55) / 400 18 px (1.6) / 600 17 px |
| Code | Martian Mono 400, 13 to 15 px |

- Lines of text are at most 64 characters. The wide Archivo is used from 20 px up. Martian Mono is
  for commands and code only.
- H1 and H2 shrink on small screens so that no word breaks.
- Logo with lettering from 120 px width, the mark alone below that, the favicon file below 24 px.
  Clear space is one colour field. No shadows, outlines or gradients.
- Cyan is too light for text on white. Links are dark text with a cyan underline.
- The docs pages use the same header, fonts and colours. Starlight's theme switch is removed.
- The site works with a keyboard and meets WCAG 2.2 AA. Page images have alt texts.
- Fonts are served from druckform.dev. The site loads nothing from other hosts and sets no cookies.
  There is no analytics.

## Building and publishing

`site/` is its own pnpm project with its own lockfile, outside the workspace. The release and the
Docker build of the package don't depend on it. Dependabot gets an entry for it.

**Build:** render the samples, turn the PDF pages into images, build the site. A sample that fails
to lint or render stops the build. PDFs and images are not committed.

**Pull requests** that touch `site/`, `docs/` or the package run the build, with the CLI and Docker
image built from the same commit. The result is attached to the run for download.

**Publishing** goes to Cloudflare Workers as static assets, without Worker code:

- After a release: once the npm package and the Docker image are out, the site is built from the
  release commit with that version. A failed site build doesn't affect the release.
- By hand, for a chosen branch, tag or commit. For a text fix while `main` has unreleased
  features, the fix is published from a branch that starts at the last release tag.

`www.druckform.dev` redirects to `druckform.dev`. The site has a sitemap and a preview image for
shared links.

**Done by the owner:**

- Create a Cloudflare API token limited to this site and add it, with the account ID, to the
  repository's GitHub secrets.
- Supply the details for the legal page (the owner's own name, a c/o postal address and an email
  address) and approve its text. The builder
  drafts the page (legal notice, privacy with Cloudflare as host) with visible placeholders.

**Order of work.** Everything merges into `main` in small steps, so the docs don't drift apart on a
long-lived branch. Until launch:

- The new docs pages replace the old guides, and README and skills link to the files on GitHub.
- The README keeps its install and kit sections.
- The letter sample and the comparison on the home page are left out of the build, so pull
  requests don't fail while the letter kit is missing.
- Publishing after a release is switched off.

One last change at launch adds the letter, points README and skills to druckform.dev, shortens the
README and switches publishing on.

**Kit versions.** Below 1.0, a kit must list the druckform minor version it runs with. The letter
kit joins the consulting kit in the release order described in `.github/workflows/README.md`, or
the site build fails after the next minor release.

## Before launch

1. druckform 0.8.0 or later is on npm.
2. The letter kit is on npm.
3. The repository has a `LICENSE` file (MIT, matching `package.json`).
4. The Docker image uses the MIT edition of PlantUML, with the diagram tests passing.
5. The legal page has its content.
6. The repository's description and website fields on GitHub are filled in.

Items 3 and 4 are small separate changes. The site can be built before the letter kit exists; it
is not published until then.

## Done when

- All six launch items are met, and druckform.dev serves the site.
- Someone with only Node and Docker follows the install section and renders a first document.
- Each sample's downloaded Markdown renders to the same document with the project files on GitHub.
- No page names a feature, command or option that the published version lacks.

## Left to the builder

- Tool for turning PDF pages into images, image formats and sizes.
- Structure of Astro components and CSS, and how Starlight is restyled.
- How links between `.md` files become page links.
- Exact page cuts in the docs, within the sections above.
- The samples' content and length, within the table above.
