# druckform.dev

The website, made with [Astro](https://astro.build/) and [Starlight](https://starlight.astro.build/). The docs pages come from [`docs/`](../docs), and the samples are rendered by druckform itself. [`.github/workflows/README.md`](../.github/workflows/README.md#website-druckformdev) describes how the site is published.

## What a build needs

- Node 26 and pnpm 9.13.2. `site/` has its own `pnpm-lock.yaml` and isn't part of the workspace above it.
- `pdftoppm`, which turns the PDF pages into images. It is in the package `poppler` (Homebrew) or `poppler-utils` (Debian, Ubuntu).
- The `druck` command from this checkout. Run `pnpm install` and `pnpm build` in the root folder.
- Docker, and an image with druckform. Without `DRUCK_DOCKER_IMAGE` the samples are rendered with the released image of the version in `packages/druckform/package.json`. If you changed druckform itself, build an image in the root folder and name it:

  ```bash
  docker build -t druckform:dev .
  export DRUCK_DOCKER_IMAGE=druckform:dev
  ```

## Commands

Run them in `site/`:

| Command | What it does |
|---|---|
| `pnpm install` | installs the packages |
| `pnpm samples` | renders the samples and makes the page images |
| `pnpm dev` | starts a local server that follows your changes |
| `pnpm build` | renders the samples, builds the site into `dist/` and checks its links |
| `pnpm build:pages` | the same without rendering the samples again |
| `pnpm test` | unit tests |
| `pnpm exec playwright install chromium` | downloads the browser for the next command, needed once |
| `pnpm test:browser` | tests the site in `dist/` in a browser |

Run `pnpm samples` first in a fresh checkout. The PDFs and images aren't in git, and `pnpm dev` and `pnpm build:pages` fail without them.

`SITE_PUBLISH=true` makes the build fail while `src/pages/legal.astro` has details in square brackets. The browser tests check the same if you set it for them too.

## Add a docs page

1. Write the page in one of the folders `start`, `write`, `design`, `kits`, `extend` or `reference` of `docs/`, with `title` and `description` at the start. Link to other pages by their file, such as `../write/tables.md`.
2. Add it to the menu in `src/lib/sidebar.ts`. `pnpm test` fails if a page is missing there.

## Add a sample

1. Write `samples/<name>.md`. The folder `samples/` is a druckform project with its own template, style and kits.
2. Add an entry to `src/samples.ts`. The home page, the overview and the sample's own page use this list.
3. Run `pnpm samples`. It stops at every error and warning of `druck lint`. Then look at all pages of the PDF.

Three places always use `security-audit`: the large image on the home page (`src/pages/index.astro`), the preview image for shared links (`src/pages/preview.png.ts`) and some browser tests. If you rename or remove this sample, change them too.
