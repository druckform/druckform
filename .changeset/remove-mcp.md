---
"@druckform/core": minor
---

The MCP server is removed; use the `druck` CLI and the Claude Code skill.

**Breaking changes**

- The MCP server is discontinued. `druck mcp` is removed; the `druckform-mcp`
  binary is no longer in the Docker image, and `DRUCKFORM_JOBS_DIR` and
  `/work/jobs` are gone. Use the `druck` CLI (and the Claude Code skill)
  instead. `@druckform/mcp` will not get further releases.
