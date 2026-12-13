# Remove the MCP server — design (short)

**Intent.** The MCP adapter (`@druckform/mcp`) is discontinued. The `druck` CLI
plus the Claude Code skill is the only supported path. Remove the adapter and
every reference to it, then cut a core release whose notes point to the breaking
changes.

**Goals**
- Delete `packages/druckform-mcp` and drop it from the workspace and lockfile.
- Remove `druck mcp` (`src/commands/mcp.ts`, its yargs entry in `src/cli.ts`).
- Docker image: no MCP package, no `druckform-mcp` binary, no `/work/jobs` dir,
  no `DRUCKFORM_JOBS_DIR`.
- CI / e2e / Dependabot: no MCP coverage path, no MCP tarball or PATH check,
  no `mcp-sdk` group.
- Docs (README, `docs/authoring.md`, `docs/extending-druckform.md`,
  `docs/migrating-to-directive-syntax.md`, `packages/druckform/README.md`,
  `.github/workflows/README.md`, `.claude-plugin/marketplace.json`): describe the
  CLI only. MCP-only material (job flow, ZIP bundle upload, MCP env vars, local
  MCP setup) is removed, not rewritten.
- Code comments that mention MCP are reworded.
- A `@druckform/core` **minor** changeset (0.x: minor carries breaking changes)
  with a **Breaking changes** section: `druck mcp` removed; `druckform-mcp` no
  longer in the Docker image; `DRUCKFORM_JOBS_DIR` and `/work/jobs` gone;
  `@druckform/mcp` is no longer developed.

**Non-goals**
- npm: `@druckform/mcp@3.0.0` stays published, not deprecated (user decision).
- History stays: `docs/superpowers/**` and existing `CHANGELOG.md` entries are
  not edited.

**Anti-goals**
- A core build, test or e2e run that still depends on the MCP package.
- Release notes that hide the removal.

**Approaches.** One sensible way: delete outright in one PR. Keeping a stub
`druck mcp` that prints "discontinued" was considered and dropped: yargs already
reports an unknown command, and a stub would keep the name alive.

**Release.** After the removal PR merges, the changesets action refreshes the
version PR (#25) to core 0.5.0 (all pending minor changesets plus this one). The
generated notes are checked for the breaking-change pointers before the user
merges #25, which publishes core to npm and pushes the Docker image.

**Left to the builder.** Exact doc wording; whether a doc section collapses or
disappears once its MCP half is gone.
