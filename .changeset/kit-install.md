---
"@druckform/core": minor
---

Kits can now be installed from npm, a git repository, a packed `.tgz` file or a folder with `druck kit add`, removed with `druck kit remove`, and restored after a clone with `druck kit install`. A project lists its kits under `kits:` in `druckform.yaml` and pins them in `druckform.lock`, which belongs in version control (outside a project: `~/.druckform/kits.yaml` and `kits.lock`); installed kits are kept read-only in `~/.druckform/kits/`, and a render never downloads anything. A kit declares the druckform versions it supports and its permissions in `package.json`; each user approves those permissions once per kit name and origin, and is asked again only when a new version wants more. Docker renders mount the installed kits and pass the approved kit variables.
