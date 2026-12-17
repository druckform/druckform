# Kits step 0: restricted process prototype

**Date:** 2026-12-17
**Result:** Feasible for component code. LaTeX needs its own containment, otherwise kits can bypass it.
The prototype was throwaway and is not in the repo.

## Design tested

- The renderer stays in the main process. Each kit gets its own Node process started with
  `--permission` and an empty environment, so each kit has only its own permissions.
- The main process bundles a kit's components into one file with esbuild, including zod and the parts
  of `@druckform/core` they use. Kit code runs only in the kit process.
- Rendering stays synchronous: a worker thread owns the kit process, the main thread waits on it.
  `ctx` functions (`token`, `color`, `asset`, `resolveSection`, glossary) are calls back to the
  renderer, limited to a fixed list.

## Compatibility and speed

All TypeScript components of `base`, `consulting` and `examples` ran as if they were external, on Node
22.23, 24.22 and 26.15 (macOS). LaTeX output, metadata, parameters and required tokens were
identical to today's for the two e2e fixtures, a document with every component example, and a
400-section document.

| | Cost |
|---|---|
| Start, per kit | about 50 ms, plus about 15 ms bundling (cacheable) |
| Normal document | a few milliseconds |
| 1,600 component calls | about 80 ms instead of 15 ms |

## What is blocked without permissions

| Access | Node 22, 24 | Node 26 |
|---|---|---|
| Files outside the kit, writing, starting programs, workers, native addons | blocked | blocked |
| Network, DNS, local sockets | **open** | blocked |
| Environment variables | none passed | none passed |
| Signals to other processes of the user | open | open |

Endless loops, memory exhaustion and a process that exits end in a clear error instead of a hang.
Console output of a component does not disturb the channel.

## Findings for the implementation

1. **LaTeX bypasses everything above.** With Tectonic's `--untrusted`, `\input` read and `\openout`
   wrote files outside the working folder. This also applies to YAML-only kits, and today to any
   template or document with raw LaTeX. On macOS, `sandbox-exec` (deprecated by Apple) blocked both
   while a normal document still compiled. Linux and Docker were not tested.
2. **Symlinks inside a kit** are followed outside it. Installation must reject them.
3. **Imports are read while bundling**, outside the restricted process. The bundler must reject files
   outside the kit; the prototype did.
4. **`undefined` becomes `null` in JSON** and broke a glossary call. The channel must handle it.
5. Messages need ids, so that a forged message cannot shift later answers.
6. Local sockets are open before Node 26. Where the user can reach Docker's socket, that is enough to
   take over the machine. This supports requiring Node 26 for kits with code.
