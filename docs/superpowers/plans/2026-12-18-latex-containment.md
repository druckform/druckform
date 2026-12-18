# LaTeX containment in Docker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the Docker image, Tectonic runs under Landlock and can read only what the render needs and write only to its work folder and package cache.

**Architecture:** The composer records every path it puts into the LaTeX. `runTectonic` gets that list and, when `DRUCKFORM_LATEX_CONTAINMENT=landlock` is set (only the image sets it), starts Tectonic through `setpriv` with one Landlock rule per allowed path. A pure function builds the `setpriv` command line; a failure to apply Landlock stops the render with its own error.

**Tech Stack:** TypeScript 6, vitest 5, Node 22, util-linux `setpriv` 2.41 (Debian 13), Tectonic 0.15 (image).

**Spec:** `docs/superpowers/specs/2026-12-18-latex-containment-design.md`

## Global Constraints

- Branch `feat/latex-containment`, created with `git checkout --no-track -b feat/latex-containment spec/latex-containment`. The PR goes into `kits`, not `main`.
- Containment is on only when `process.env.DRUCKFORM_LATEX_CONTAINMENT === "landlock"`. Without it, `runTectonic` behaves exactly as today. Local renders are not contained.
- Never fall back to an uncontained render when the variable is set: a failure to apply Landlock is an error.
- Paths are allowed exactly. A file gets the right `read-file`; a folder gets `read-file,read-dir`. `setpriv` rejects `read-dir` on a file ("Invalid argument") and rejects a path that does not exist, so missing paths are dropped before building the rules.
- Tectonic is started with its work folder as current folder (`cwd`).
- Docker base image: `node:22-trixie-slim` for both stages, replacing `node:22-slim`.
- Before each commit, from the repo root: `pnpm biome check .` and `pnpm -w build`. Unset `DRUCKFORM_TEMPLATES_DIR` for manual runs. In tests, unset env vars with `Reflect.deleteProperty`.
- Never commit `docs/comments.md`; stage files by explicit path.
- No client context in code, commits or docs.

## Review Focus

1. **Missing packages in Docker:** a document using a LaTeX package not in the image's prewarmed cache must still render; Tectonic downloads it, which needs `/etc/ssl`, `/etc/ca-certificates`, `/etc/resolv.conf`, `/etc/hosts`, `/etc/nsswitch.conf`, `/etc/host.conf`. Pinned by the download probe in Task 4.
2. **Image paths outside the assets folder:** an image reference that `resolveAssetPath` rejects stays a relative reference and must not be recorded (and must not crash the render). Pinned in Task 3.
3. **`ctx.asset` returning a folder** (font folders): recorded as a folder, gets `read-dir`. Pinned in Task 1 (classification) and Task 3 (recording).
4. **Tectonic installed through a symlink** (`/usr/local/bin/tectonic` may be a link): the execute rule uses the real path. Pinned in Task 2.
5. **Kernel or runtime without Landlock:** `setpriv` fails before Tectonic starts; the user sees a finding that names containment, not a LaTeX error and not a missing Tectonic. Pinned in Task 2.

---

### Task 1: The `setpriv` command line

**Files:**
- Create: `packages/druckform/src/latex/containment.ts`
- Test: `packages/druckform/tests/unit/containment.test.ts`

**Interfaces:**
- Produces:
  - `type AllowedPath = { path: string; kind: "file" | "dir" }`
  - `classifyPaths(paths: Iterable<string>): AllowedPath[]`: resolves each to an absolute path, drops paths that do not exist, dedupes, `kind` from `fs.statSync`.
  - `SYSTEM_READ_PATHS: readonly string[]` = `["/usr", "/etc/fonts", "/var/cache/fontconfig", "/etc/ssl", "/etc/ca-certificates", "/etc/resolv.conf", "/etc/hosts", "/etc/nsswitch.conf", "/etc/host.conf"]`
  - `tectonicCacheDir(env: NodeJS.ProcessEnv, home: string): string`: `env.TECTONIC_CACHE_DIR`, else `<XDG_CACHE_HOME or home/.cache>/Tectonic`.
  - `landlockArgs(spec: { tectonic: string; readable: AllowedPath[]; writable: string[]; tectonicArgs: string[] }): string[]`: the arguments for `setpriv`.

- [ ] **Step 1: Write the failing tests**

```ts
describe("landlockArgs", () => {
  const args = landlockArgs({
    tectonic: "/usr/local/bin/tectonic",
    readable: [{ path: "/usr", kind: "dir" }, { path: "/w/logo.png", kind: "file" }],
    writable: ["/tmp/druckform-x", "/root/.cache/Tectonic"],
    tectonicArgs: ["--untrusted", "/tmp/druckform-x/document.tex"],
  });
  it("starts with no-new-privs and the fs access set", () => {
    expect(args.slice(0, 3)).toEqual(["--no-new-privs", "--landlock-access", "fs"]);
  });
  it("lets only Tectonic run", () => {
    expect(args).toContain("path-beneath:execute,read-file:/usr/local/bin/tectonic");
  });
  it("gives folders read-dir and files read-file only", () => {
    expect(args).toContain("path-beneath:read-file,read-dir:/usr");
    expect(args).toContain("path-beneath:read-file:/w/logo.png");
  });
  it("gives the writable folders the write rights", () => {
    expect(args).toContain(
      "path-beneath:read-file,read-dir,write-file,make-reg,make-dir,remove-file,remove-dir,refer,truncate:/tmp/druckform-x",
    );
  });
  it("ends with tectonic and its arguments", () => {
    expect(args.slice(-3)).toEqual(["/usr/local/bin/tectonic", "--untrusted", "/tmp/druckform-x/document.tex"]);
  });
  it("puts every rule after its own --landlock-rule flag", () => {
    for (const [i, a] of args.entries()) if (a.startsWith("path-beneath:")) expect(args[i - 1]).toBe("--landlock-rule");
  });
});

describe("classifyPaths", () => {
  it("drops missing paths, dedupes, and tells files from folders", () => {
    // temp folder with a file `a.png` and a subfolder `fonts`
    expect(classifyPaths([file, file, dir, path.join(tmp, "missing.png")])).toEqual([
      { path: file, kind: "file" },
      { path: dir, kind: "dir" },
    ]);
  });
});

describe("tectonicCacheDir", () => {
  it("prefers TECTONIC_CACHE_DIR", () => expect(tectonicCacheDir({ TECTONIC_CACHE_DIR: "/c" }, "/h")).toBe("/c"));
  it("uses XDG_CACHE_HOME", () => expect(tectonicCacheDir({ XDG_CACHE_HOME: "/x" }, "/h")).toBe("/x/Tectonic"));
  it("falls back to ~/.cache", () => expect(tectonicCacheDir({}, "/root")).toBe("/root/.cache/Tectonic"));
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @druckform/core exec vitest run tests/unit/containment.test.ts`
Expected: FAIL, module `../../src/latex/containment.js` not found.

- [ ] **Step 3: Implement the four exports in `src/latex/containment.ts`**

Rule order in `landlockArgs`: `--no-new-privs --landlock-access fs`, the execute rule, the readable rules in the given order, the writable rules, then `tectonic` and `tectonicArgs`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter @druckform/core exec vitest run tests/unit/containment.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/druckform/src/latex/containment.ts packages/druckform/tests/unit/containment.test.ts
git commit -m "feat: build the setpriv command line that contains Tectonic"
```

---

### Task 2: `runTectonic` runs contained when the image asks for it

**Files:**
- Modify: `packages/druckform/src/latex/tectonic.ts`
- Modify: `packages/druckform/src/commands/render.ts` (the `catch` around `runTectonic`, about line 144)
- Test: `packages/druckform/tests/unit/tectonic-containment.test.ts`

**Interfaces:**
- Consumes: Task 1's `classifyPaths`, `SYSTEM_READ_PATHS`, `tectonicCacheDir`, `landlockArgs`.
- Produces:
  - `class ContainmentError extends Error` exported from `src/latex/tectonic.ts`.
  - `runTectonic(texPath: string, outputPdf: string, document?: string, readable: string[] = [], deps: { spawn?: typeof spawnSync; env?: NodeJS.ProcessEnv } = {}): TectonicResult`
  - `render.ts` turns a `ContainmentError` into an error result with one finding (`component: "document"`), like `MissingToolError` and `OutputError` today.

- [ ] **Step 1: Write the failing tests**

Each test writes a `document.tex` into a temp work folder and passes a fake `spawn` that records its call and returns a result; for the success case, the fake writes `document.pdf` into the work folder.

```ts
const ON = { DRUCKFORM_LATEX_CONTAINMENT: "landlock", PATH: binDir }; // binDir holds an executable file `tectonic`

it("runs tectonic directly when the variable is not set", () => {
  runTectonic(tex, out, undefined, [], { spawn, env: { PATH: binDir } });
  expect(calls[0].command).toBe("tectonic");
});
it("runs setpriv with the work folder as cwd when the variable is set", () => {
  runTectonic(tex, out, undefined, [logo], { spawn, env: ON });
  expect(calls[0].command).toBe("setpriv");
  expect(calls[0].options.cwd).toBe(workDir);
  expect(calls[0].args).toContain(`path-beneath:read-file:${logo}`);
  expect(calls[0].args).toContain("path-beneath:read-file,read-dir:/usr"); // when /usr exists
  expect(calls[0].args.at(-1)).toBe(tex);
});
it("uses the real path of a tectonic that is a symlink", () => {
  // binDir/tectonic is a symlink to realBin/tectonic
  runTectonic(tex, out, undefined, [], { spawn, env: ON });
  expect(calls[0].args).toContain(`path-beneath:execute,read-file:${fs.realpathSync(realTectonic)}`);
});
it("throws ContainmentError when setpriv cannot apply Landlock", () => {
  spawn = fake({ status: 1, stdout: "", stderr: "setpriv: landlock_create_ruleset failed: Function not implemented\n" });
  expect(() => runTectonic(tex, out, undefined, [], { spawn, env: ON })).toThrow(ContainmentError);
  expect(() => runTectonic(tex, out, undefined, [], { spawn, env: ON })).toThrow(/could not be contained.*Function not implemented/s);
});
it("throws ContainmentError, not a missing-tectonic error, when setpriv is missing", () => {
  spawn = fake({ error: Object.assign(new Error("spawn setpriv ENOENT"), { code: "ENOENT" }) });
  expect(() => runTectonic(tex, out, undefined, [], { spawn, env: ON })).toThrow(/setpriv/);
});
it("reports a LaTeX error inside the container as a normal failed render", () => {
  spawn = fake({ status: 1, stdout: "", stderr: "error: document.tex:3: Undefined control sequence\n" });
  expect(runTectonic(tex, out, undefined, [], { spawn, env: ON }).ok).toBe(false);
});
```

Plus one in `tests/integration/render-output.test.ts` style (mocking `runTectonic` to throw `new ContainmentError("LaTeX could not be contained: x")`): `renderCommand` with `--json` prints `status: "error"` and a finding whose message contains `could not be contained`.

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @druckform/core exec vitest run tests/unit/tectonic-containment.test.ts`
Expected: FAIL, `ContainmentError` is not exported.

- [ ] **Step 3: Implement**

When contained: find `tectonic` on `env.PATH` (first executable entry; none → the existing `missingToolError("tectonic")`), take its `fs.realpathSync`, build `readable` from `SYSTEM_READ_PATHS` plus the given paths through `classifyPaths`, `writable` = `[workDir, tectonicCacheDir(env, os.homedir())]` (create the cache folder if missing, so `setpriv` can open it), and spawn `setpriv` with `landlockArgs(...)` and `{ cwd: workDir, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 }`. The Tectonic arguments stay exactly as today.

A non-zero exit whose stderr starts with `setpriv:` is a `ContainmentError` with the message `LaTeX could not be contained: <first stderr line without "setpriv: ">. The render was stopped; druckform never renders uncontained in Docker.` An `ENOENT` for `setpriv` is a `ContainmentError` that names `setpriv`. Uncontained runs also get `cwd: workDir`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter @druckform/core exec vitest run tests/unit/tectonic-containment.test.ts tests/integration/render-output.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/druckform/src/latex/tectonic.ts packages/druckform/src/commands/render.ts packages/druckform/tests/unit/tectonic-containment.test.ts packages/druckform/tests/integration/render-output.test.ts
git commit -m "feat: run Tectonic under Landlock when the image asks for it"
```

---

### Task 3: The composer records the paths it puts into the LaTeX

**Files:**
- Modify: `packages/druckform/src/latex/composer.ts` (`ComposeResult`, `ctxFor`, the two `EmitOpts` objects)
- Modify: `packages/druckform/src/sdk/asset-resolver.ts` (`AssetResolverOptions`)
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (`EmitOpts`, the `image` case)
- Modify: `packages/druckform/src/commands/render.ts` (pass the paths to `runTectonic`)
- Test: `packages/druckform/tests/integration/template-assets.test.ts`, `packages/druckform/tests/unit/asset-resolver.test.ts` (create if missing)

**Interfaces:**
- Consumes: Task 2's `runTectonic(..., readable: string[])`.
- Produces:
  - `ComposeResult` gains `readable: Set<string>`.
  - `AssetResolverOptions` gains `readable?: Set<string>`; every path the resolver returns is added (for an SVG, the converted PDF it returns).
  - `EmitOpts` gains `readable?: Set<string>`; the `image` case adds `src` only when `resolveAssetPath` succeeded.
  - `render.ts` calls `runTectonic(texPath, outPdf, doc.rootFile, [...readable])`.

- [ ] **Step 1: Write the failing tests**

```ts
// asset-resolver.test.ts
it("records the path it returns", () => {
  const readable = new Set<string>();
  const resolve = createAssetResolver({ templateDir: LOGO_DIR, workDir: tmp, cache: new Map(), readable });
  expect(readable).toEqual(new Set([resolve("logo.pdf")]));
});
it("records a folder it returns", () => {
  // templateDir contains a subfolder `fonts`
  resolve("fonts");
  expect(readable.has(path.join(templateDir, "fonts"))).toBe(true);
});

// template-assets.test.ts, next to the existing test (runTectonic is already mocked there)
it("passes the template's asset and the document's images to runTectonic", async () => {
  // render documents/valid.md with template `logotheme`, as the existing test does
  const readable = vi.mocked(runTectonic).mock.calls.at(-1)?.[3];
  expect(readable).toContain(path.join(LOGO_DIR, "logo.pdf"));
});
it("does not record an image that points outside the assets folder", async () => {
  // a document in a temp folder with ![x](../outside.png), assets folder = that temp folder
  expect(vi.mocked(runTectonic).mock.calls.at(-1)?.[3]).not.toContain(outsidePath);
});
```

Also a test that a document image inside the assets folder is recorded (a temp document with `![logo](logo.png)` and `logo.png` next to it).

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @druckform/core exec vitest run tests/unit/asset-resolver.test.ts tests/integration/template-assets.test.ts`
Expected: FAIL, nothing is recorded (`readable` empty or argument `undefined`).

- [ ] **Step 3: Implement** as in the Interfaces block. One `Set` per `composeDocument` call, created next to `svgCache`. `preview-component` needs no change: it goes through `renderToFile`.

- [ ] **Step 4: Run the tests, then the whole suite**

Run: `pnpm --filter @druckform/core exec vitest run tests/unit/asset-resolver.test.ts tests/integration/template-assets.test.ts`, then `env -u DRUCKFORM_TEMPLATES_DIR pnpm --filter @druckform/core test`
Expected: PASS, whole suite green.

- [ ] **Step 5: Commit**

```bash
git add packages/druckform/src/latex/composer.ts packages/druckform/src/sdk/asset-resolver.ts packages/druckform/src/latex/tokens-to-latex.ts packages/druckform/src/commands/render.ts packages/druckform/tests/unit/asset-resolver.test.ts packages/druckform/tests/integration/template-assets.test.ts
git commit -m "feat: tell Tectonic exactly which files a render uses"
```

---

### Task 4: The image turns containment on, proven end to end

**Files:**
- Modify: `Dockerfile` (both `FROM` lines; `ENV`)
- Modify: `tests/e2e/in-container.sh` (a new section before the invalid-document section)
- Modify: `README.md` (section "Running with Docker"), `docs/extending-druckform.md` (pipeline step 6)
- Create: `.changeset/latex-containment.md`

**Interfaces:**
- Consumes: Task 2's variable name `DRUCKFORM_LATEX_CONTAINMENT` and value `landlock`; Task 2's error text `could not be contained`.

- [ ] **Step 1: Write the failing e2e section** in `in-container.sh`, using its `banner`, `fail`, `assert_contains`, `assert_absent` helpers and the folder `$WORK` the document renders from:

  - `secret.txt` in `$WORK` with `E2E-SECRET-7f3a`, and `keep.txt` with `E2E-KEEP-original`.
  - `contain-read.md`: a `:::raw{format=latex}` block that opens `$WORK/secret.txt` with `\openin`, writes `READ-BLOCKED` when `\ifeof`, else the line read. Render with `--template base`; expect exit 0; `pdftotext` contains `READ-BLOCKED` and not `E2E-SECRET-7f3a`.
  - `contain-write.md`: a raw block that `\immediate\openout`s `$WORK/keep.txt` and writes `E2E-KEEP-overwritten`. Expect a non-zero exit, and `keep.txt` still contains `E2E-KEEP-original`.
  - `contain-download.md`: a raw block `\IfFileExists{lipsum.sty}{DOWNLOAD-OK}{DOWNLOAD-FAILED}`. Expect exit 0 and `DOWNLOAD-OK` in the PDF text.

  The documents are written by the script with heredocs, because the paths are absolute.

- [ ] **Step 2: Run the e2e to verify it fails**

Run: `env -u DRUCKFORM_TEMPLATES_DIR ./tests/e2e/run-e2e.sh druckform:e2e-containment`
Expected: FAIL in the new section: the PDF contains `E2E-SECRET-7f3a` (the image still runs uncontained).

- [ ] **Step 3: Change the Dockerfile**

Both stages `FROM node:22-trixie-slim`. In the runtime stage, next to `ENV PLANTUML_JAR`: `ENV DRUCKFORM_LATEX_CONTAINMENT=landlock`. `setpriv` comes with util-linux in the base image; add nothing for it, but fix any apt package that Debian 13 renamed (check the build output).

- [ ] **Step 4: Run the e2e to verify it passes**

Run: `env -u DRUCKFORM_TEMPLATES_DIR ./tests/e2e/run-e2e.sh druckform:e2e-containment`
Expected: `=== E2E passed ===`, all old sections included. Afterwards remove the image: `docker image rm druckform:e2e-containment`.

- [ ] **Step 5: Docs and changeset**

README, "Running with Docker": one short paragraph: in the image, Tectonic can read only the files the render uses and write only to its work folder; raw LaTeX that opens other files fails there; local renders are not contained. `docs/extending-druckform.md` step 6: "Run `tectonic` (no shell-escape, `minted` is forbidden; in Docker under Landlock, see the README)". Changeset `"@druckform/core": minor` with one paragraph saying the same, and that the image now uses Debian 13.

- [ ] **Step 6: Commit**

```bash
git add Dockerfile tests/e2e/in-container.sh README.md docs/extending-druckform.md .changeset/latex-containment.md
git commit -m "feat: contain LaTeX in the Docker image"
```
