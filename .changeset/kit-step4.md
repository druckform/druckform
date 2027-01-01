---
"@druckform/core": minor
---

druckform ships no kit. The consulting kit lives in its own repository and is installed like
any other kit; company kits can be handed out as Claude Code plugins.

Removed, and what to use instead:

- The bundled `@druckform/consulting-kit` and `template: consulting`. `template: consulting` is
  now an unknown template. Install the kit and name it in the document:

  ```bash
  druck kit add @druckform/consulting-kit      # in a project; -g for all your documents
  ```

  ```yaml
  template: base
  use: [consulting]
  ```

  Its `finding` component is code: it renders locally only on Node 26 or later, otherwise with
  `--engine docker`. `druck kit list` no longer shows a "bundled" kit. The consulting examples
  moved from the examples gallery to the kit's README.
- `DRUCKFORM_TEMPLATES_DIR`. While it is set, every command fails with a message that says what
  to do: put the templates into a project's `templates/` folder, or make them a kit
  (`druck kit new <name>`, move the templates into its `templates/` folder, then
  `druck kit add -g file:<kit folder>`). The Docker image no longer sets it.
- `druck new template` outside a project. It now fails and says to run it in a project or to
  create a kit. `druck new component --template <t>` outside a project writes into
  `./templates/<t>/components/`, the layout of a kit folder.

New:

- `druck kit new <name> --plugin [--standalone]` creates a Claude Code plugin around a kit, and
  `druck kit pack --plugin <dir>` packs it to `<dir>/kit.tgz` and sets the plugin's version to
  the kit's. The plugin depends on the druckform plugin; `--standalone` carries druckform's
  skill instead.
- druckform keeps a copy of every added `.tgz` kit in `~/.druckform/tarballs/`. `kit install`
  uses it when the file is gone, and adding a `.tgz` whose content is already installed does
  nothing and asks for no approval, whatever its path. `druck kit prune` removes copies no
  lockfile needs.
- The "needs Node 26" error and warning end with
  `Upgrade to Node 26, or render with --engine docker.`
