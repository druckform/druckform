---
"@druckform/core": minor
---

Code components from a project, from a kit you add, or from `DRUCKFORM_TEMPLATES_DIR` run
in a restricted Node process, one per owner, with Node's permission model. The process can
read its own folder and nothing else, unless the owner declares more:

```yaml
# druckform.yaml
permissions:
  network: true
  readProject: true
  writeProject: true
  programs: true
  env: [EXCHANGE_API_KEY]
```

A kit declares the same keys in `package.json` under `druckform.permissions`. Components
see what they may use in `ctx.permissions`. `druck render` and `druck preview-component`
use a project's permissions only after you approve them: they ask in a terminal, and
otherwise point to the new `druck approve`, which needs a terminal. Approvals are stored in
`~/.druckform/approvals.yaml`. `lint`, `doctor`, `components` and `templates` run project
code with no permissions; `doctor` notes permissions that are not approved yet, without
failing. A call that takes longer than 30 s stops the process; the heap is
capped at 512 MB. Bundled templates and kits run as before.

Kits with code need Node 26. Everything else needs Node 22.13 or later (`engines` is now
`>=22.13`). On Node 22 and 24 project code also runs restricted, but the network is not
blocked there. The Docker image now uses Node 26 (`node:26-trixie-slim`). When the CLI
relays to Docker, it checks the approval on your machine, mounts your approvals file
read-only and passes the approved `env` variables.

**Upgrading**

- Project components that read files, use the network or read environment variables stop
  working until `druckform.yaml` declares the permission and you run `druck approve`.
- Project components that import npm packages from outside the project folder (for example
  a `node_modules` above it) stop working; the error names the package. Install the package
  in the project, or copy the code into it.
- Components in `DRUCKFORM_TEMPLATES_DIR` lose every permission. Move them into a project
  if they need one.
- Bundled components are unchanged.
