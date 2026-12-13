# Remove the MCP server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Delete the discontinued `@druckform/mcp` adapter and every reference to it, with a core changeset that points to the breaking changes.

**Architecture:** Pure removal. The core package never imported the MCP package; the only coupling is the `druck mcp` launcher, the Docker image, the e2e harness, CI config and docs.

**Tech Stack:** pnpm workspace, yargs CLI, vitest, Dockerfile, bash e2e, changesets.

**Spec:** `docs/superpowers/specs/2026-12-13-remove-mcp-design.md`

## Global Constraints

- Branch `remove-mcp` (from origin/main, `--no-track`). Stage by explicit path; never commit `docs/comments.md` or `packages/druckform-mcp/tests/fixtures/.!68436!zipslip.zip` (the latter disappears with the package directory; delete it from disk, do not stage it).
- Before every commit: `pnpm biome check .` and `pnpm -w build` pass.
- Do not edit `docs/superpowers/**` (except this plan/spec) or existing `CHANGELOG.md` entries.
- Do not touch npm (no deprecate, no unpublish).
- Release notes must point to the breaking changes.
- No mention of where the request came from in any repo text.

## Review Focus

- `pnpm install --frozen-lockfile` (Dockerfile, CI) fails if the lockfile still lists the deleted importer → Task 1 regenerates the lockfile and runs a frozen install.
- `druck mcp` must give yargs' normal unknown-command error, exit non-zero → Task 1 test.
- Docker build must not COPY a missing path → Task 2 greps the Dockerfile for `druckform-mcp`.
- e2e must not pack or install a second tarball → Task 2 greps `tests/e2e`.
- A stray MCP mention in user-facing docs → Task 3 ends with a repo-wide grep.

---

### Task 1: Delete the package and `druck mcp`

**Files:**
- Delete: `packages/druckform-mcp/` (whole directory)
- Delete: `packages/druckform/src/commands/mcp.ts`
- Modify: `packages/druckform/src/cli.ts` (import line 6, `.command("mcp", …)` block ~154-161)
- Modify: `pnpm-lock.yaml` (regenerated)
- Modify: `packages/druckform/src/engine/docker-relay.ts:88`, `packages/druckform/src/latex/tectonic.ts:41` (reword comments that mention MCP; no behaviour change)
- Test: `packages/druckform/tests/integration/version.test.ts` (add a describe, same spawn pattern)

- [ ] **Step 1: Write the failing test** in `version.test.ts`:

```ts
describe("druck mcp", () => {
  it("is not a command any more", () => {
    const res = spawnSync("node", [CLI, "mcp"], { encoding: "utf8" });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/Unknown argument: mcp/);
  });
});
```

- [ ] **Step 2:** `pnpm -w build && pnpm --filter @druckform/core exec vitest run tests/integration/version.test.ts` → FAIL (today `druck mcp` reaches the spawn and prints `druckform-mcp not found`). If yargs' wording differs, match the real unknown-command message and note it.
- [ ] **Step 3:** Remove the command and its file; `rm -rf packages/druckform-mcp`; `pnpm install` to regenerate the lockfile; then `pnpm install --frozen-lockfile` must succeed. Reword the two comments.
- [ ] **Step 4:** `pnpm -w build && pnpm --filter @druckform/core test` → all pass, including the new test.
- [ ] **Step 5: Commit** — `git add -A packages/druckform-mcp` (records deletions) plus the explicit core paths and `pnpm-lock.yaml`; message `feat!: remove the MCP server and druck mcp`.

### Task 2: Docker image, e2e harness, CI and Dependabot

**Files:**
- Modify: `Dockerfile` (line 12 manifest COPY; lines 99-100, 106 runtime COPYs; lines 113-114 symlink; `ENV DRUCKFORM_JOBS_DIR`; `/work/jobs` in the `mkdir`)
- Modify: `tests/e2e/run-e2e.sh:114` (drop the MCP `pnpm pack`)
- Modify: `tests/e2e/in-container.sh:7,143,146` (header comment, install only the core tarball, drop the `druckform-mcp` PATH check)
- Modify: `.github/workflows/ci.yml:64` (drop the MCP coverage path)
- Modify: `.github/dependabot.yml:10-11` (drop the `mcp-sdk` group)

- [ ] **Step 1:** Make the edits.
- [ ] **Step 2:** `git grep -n -i "mcp\|DRUCKFORM_JOBS_DIR\|/work/jobs" -- Dockerfile tests/e2e .github/workflows/ci.yml .github/dependabot.yml` → no output.
- [ ] **Step 3:** `bash -n tests/e2e/run-e2e.sh tests/e2e/in-container.sh` → no output. If Docker is available locally, `docker build -t druckform:remove-mcp .` succeeds; otherwise the PR's "Build image + smoke test" and e2e jobs are the gate (say so in the report).
- [ ] **Step 4: Commit** — explicit paths; `chore: drop MCP from the Docker image, e2e and CI`.

### Task 3: Docs, plugin listing, changeset

**Files:**
- Modify: `README.md` (package list line 15; lines 39, 43, 50, 59, 93; the whole local-MCP-testing section ~115-187 goes)
- Modify: `docs/extending-druckform.md` (intro line 4; surfaces table line 22; pipeline sentence line 24; command table line 66; section "2. The MCP workflow" ~125-234 goes and later section numbers shift; lines 791-793 drop the MCP alternatives; 1279 and 1382 lose the MCP clauses; env table rows 1421-1424 go)
- Modify: `docs/authoring.md` (line 200, 220; ZIP-bundle upload material ~775-795 and the MCP validate line 809 go; keep the CLI parts)
- Modify: `docs/migrating-to-directive-syntax.md:84,92` (drop the MCP alternatives)
- Modify: `packages/druckform/README.md:76,81`
- Modify: `.github/workflows/README.md:15`
- Modify: `.claude-plugin/marketplace.json:17` → `"Reference skill for rendering Markdown to PDF via LaTeX with the druck CLI."`
- Create: `.changeset/remove-mcp.md`

- [ ] **Step 1:** Edit the docs. Removed sections leave no dangling links or "see section N" references (`git grep -n "#2-the-mcp-workflow\|section 2"` and fix renumbered cross-references).
- [ ] **Step 2:** Create the changeset:

```md
---
"@druckform/core": minor
---

**Breaking changes**

- The MCP server is discontinued. `druck mcp` is removed; the `druckform-mcp`
  binary is no longer in the Docker image, and `DRUCKFORM_JOBS_DIR` and
  `/work/jobs` are gone. Use the `druck` CLI (and the Claude Code skill)
  instead. `@druckform/mcp` will not get further releases.
```

- [ ] **Step 3:** `git grep -n -i "mcp" -- . ':!docs/superpowers' ':!**/CHANGELOG.md' ':!.changeset/remove-mcp.md'` → no output.
- [ ] **Step 4:** `pnpm biome check .` and `pnpm -w build` pass; `node -e "JSON.parse(require('fs').readFileSync('.claude-plugin/marketplace.json','utf8'))"` succeeds.
- [ ] **Step 5: Commit** — explicit paths plus the spec and this plan; `docs: remove MCP from the docs; changeset with breaking changes`.

### After the tasks (controller, not a task)

Push `remove-mcp`, open the PR, wait for the three CI jobs. After the user merges, check that the refreshed version PR (#25) shows core 0.5.0 and that its notes carry the **Breaking changes** sections (remove-mcp, glossary, landscape); report them for the user to merge.
