# GitHub Actions — Release setup

## npm publishing — OIDC trusted publishing (no token)

`release.yml` publishes to npm via **OIDC trusted publishing** — there is **no `NPM_TOKEN` secret**. Auth is derived from the workflow's OIDC identity, so the only requirements are:

1. `release.yml` grants `id-token: write` (already set).
2. The runner upgrades npm to ≥ 11.5.1 before publishing (the `Upgrade npm for OIDC trusted publishing` step). `changeset publish` runs `pnpm publish`, which delegates to the system npm CLI, so the upgraded npm does the OIDC exchange.
3. **Each package has a Trusted Publisher configured on npmjs.com.** Do this once per package:
   - npmjs.com → **@druckform/core** → Settings → **Trusted Publisher** → **GitHub Actions**
     - Organization or user: `druckform`
     - Repository: `druckform`
     - Workflow filename: `release.yml` (filename only — not the full path)
     - Environment: *(leave blank)*
4. `package.json` `repository.url` must match the publishing repo (`github.com/druckform/druckform`) — it does. The GitHub OIDC token, the npm trusted-publisher config, and `repository.url` must all agree, or npm returns a misleading `E404`.

Provenance attestations are generated automatically under OIDC (no `--provenance` flag needed).

> **First publish was bootstrapped manually** (`npm login` + `npm publish`) because a trusted publisher can only be configured for a package that already exists. OIDC handles every release from now on.

## Release order: the consulting kit first

druckform's tests install `@druckform/consulting-kit` at the exact version pinned in `packages/druckform/package.json` (`devDependencies`), and a kit installs only into the druckform minors its `druckform.versions` lists. Before releasing druckform 0.N:

1. Publish a kit version that lists `0.(N-1)` and `0.N` (its CI tests both), from the `druckform/consulting-kit` repository.
2. Bump the pin in `packages/druckform/package.json` to that version (Dependabot opens the PR for a published version).
3. Release druckform 0.N.

Between releases the pinned kit therefore always lists the minor druckform reports.

The docs name the current version, for example in image tags. `pnpm run version`, which creates the version PR, writes the new version into them with `packages/druckform/scripts/sync-docs-version.mjs`. The test `docs-version.test.ts` fails if the docs and `packages/druckform/package.json` differ. Its message names the file, the line and this script. So don't change these numbers by hand before a release.

The website renders its samples with the kits in `site/samples/druckform.lock`. They must list `0.N` too, or the site build fails after the release. Before step 3, run `druck kit update` in `site/samples/` and commit `druckform.lock`.

The letter kit doesn't exist yet. Once it is on npm and a sample uses it, publish it in step 1 as well, next to the consulting kit.

## Website druckform.dev

`site.yml` builds the site. For a pull request it uses the CLI and the Docker image of that commit and attaches the result to the run as `site`. It publishes the site to Cloudflare in two cases:

- after a release, if the repository variable `SITE_PUBLISH` is `true`
- when you start it by hand

### Set up once

1. In Cloudflare, add the domain `druckform.dev` to your account and wait until it is active.
2. Create an API token: **Manage Account → Account API tokens → Create Token**, as a custom token.
   - Permission: **Account → Workers Scripts → Edit**. Nothing else.
   - Account: only the one with `druckform.dev`. Cloudflare can't limit this permission to one Worker, so the token can change every Worker in the account.
   - If publishing fails at the domain with an authentication error, add **Zone → Workers Routes → Edit** for the zone `druckform.dev`.
3. On GitHub, open **Settings → Secrets and variables → Actions → Secrets** and add:
   - `CLOUDFLARE_API_TOKEN`: the token
   - `CLOUDFLARE_ACCOUNT_ID`: the account ID from the Cloudflare dashboard
4. Fill in `site/src/pages/legal.astro`. Every build that publishes fails while the page has placeholders in square brackets.
5. In Cloudflare, open **DNS → Records** and look at the records for `druckform.dev` itself. Remove a `CNAME`, `A` or `AAAA` record that is no longer needed. If you don't know what one is for, find out first, because the next step replaces it without asking.
6. Publish once by hand, as described below. This creates the Worker `druckform-site`, the DNS record for `druckform.dev` and the certificate.
7. Redirect `www.druckform.dev` in Cloudflare:
   - **DNS → Records**: add an `AAAA` record with the name `www` and the address `100::`, proxied. Cloudflare needs it to answer for `www`.
   - **Rules → Redirect Rules**: add a rule with the wildcard pattern `http*://www.druckform.dev/*`, the target `https://druckform.dev/${2}`, status 301, and **Preserve query string** on.
8. To publish after every release, open **Settings → Secrets and variables → Actions → Variables** and add `SITE_PUBLISH` with the value `true`. Delete the variable to stop. It doesn't affect publishing by hand.

### Publish by hand

1. Open **Actions → Site → Run workflow**.
2. Leave **Use workflow from** at `main`.
3. Enter the branch, the tag or the full commit SHA in the `ref` field, for example `@druckform/core@0.9.0`.

The version in `packages/druckform/package.json` at that ref needs a Docker image. Otherwise the run stops with `druckform <version> has no Docker image. Choose a released version.` The ref also has to contain `site/`, which 0.8.0 and older releases don't. Until a release contains it, use `main` as the ref, also for the first publish.

After that, don't publish `main` while it has unreleased features, because the docs would describe them.

### Publish a text fix between releases

1. Start a branch at the last release tag, for example:

   ```bash
   git fetch --tags
   git switch -c site-fix '@druckform/core@0.9.0'
   ```

2. Change the text, commit, and push the branch with `git push -u origin site-fix`.
3. Publish by hand with `site-fix` as the ref.
4. Bring the same change into `main` with a pull request. The next release publishes `main`, and the fix would be lost otherwise.

### If publishing fails after a release

The npm package and the Docker image are already out and stay as they are. Only the run is marked as failed.

If the site failed, publish the release tag by hand.

### If you push to `main` during a release

The running release workflow, including the site, goes on to its end. The new run waits for it. GitHub keeps only the newest waiting run: if you push again, it replaces the one that was waiting. The newest run contains all earlier commits, so usually nothing is lost.

The exception is the merge of the version PR. If its run is still waiting and a push with a changeset replaces it, the new run opens another version PR instead of publishing. So merge nothing else until the run of the version PR has started.

## Other secrets

| Secret | Used by | Notes |
|---|---|---|
| `TURBO_TOKEN` | ci.yml, release.yml | Turborepo remote cache — [turbo.build](https://turbo.build/repo/docs/core-concepts/remote-caching); leave unset to skip caching |
| `TURBO_TEAM` | ci.yml, release.yml | Turborepo team slug (omit if unused) |
| `CLOUDFLARE_API_TOKEN` | site.yml, release.yml | See [Website druckform.dev](#website-druckformdev) |
| `CLOUDFLARE_ACCOUNT_ID` | site.yml, release.yml | See [Website druckform.dev](#website-druckformdev) |

`GITHUB_TOKEN` is provided automatically for GHCR push + Changesets PR operations. It needs **read/write** workflow permissions: repo (or org) → Settings → Actions → General → Workflow permissions → "Read and write permissions".

## pnpm version

Pinned to **9.13.2** in `package.json` (`packageManager`), `Dockerfile`, `ci.yml`, `release.yml`, and `site.yml`. **Do not use 9.14.x** — it broke `pnpm publish` arg-forwarding to npm (pnpm#8788), which surfaced as `EINVALIDTAGNAME` during `changeset publish`.

## GHCR visibility

The image `ghcr.io/druckform/druckform` is created **private** on its first push. After the first release run, make it public and link it to the repo:

GitHub → org **druckform** → Packages → **druckform** → Package settings →
- **Change visibility → Public** (so `docker run ghcr.io/druckform/druckform:latest` works for plugin users)
- **Manage Actions access** → add repo `druckform/druckform` with **Write**
