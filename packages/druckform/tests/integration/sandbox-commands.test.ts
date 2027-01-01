import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The tests read the composed LaTeX instead of compiling it.
const composed = vi.hoisted(() => ({ tex: "" }));
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn((texPath: string) => {
    composed.tex = fs.readFileSync(texPath, "utf8");
    return { ok: true, log: "" };
  }),
}));

import { componentsCommand } from "../../src/commands/components.js";
import { doctorCommand } from "../../src/commands/doctor.js";
import { lintCommand } from "../../src/commands/lint.js";
import { previewComponentCommand } from "../../src/commands/preview-component.js";
import { renderCommand } from "../../src/commands/render.js";
import { runTectonic } from "../../src/latex/tectonic.js";
import { storeApproval } from "../../src/sandbox/approvals.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import { Sandbox } from "../../src/sandbox/sandbox.js";
import type {
  ComponentDef,
  ComponentsContract,
  LintContract,
  RenderContract,
} from "../../src/sdk/types.js";
import { testCtx } from "../helpers/render-component.js";
import { run } from "../helpers/run-command.js";
import { writeFiles } from "../helpers/temp-kit.js";

const NET = `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "net", description: "d", acceptsChildren: false, form: "leaf" };
export const render = (_p, _c, ctx) => "PERM-" + String(ctx.permissions.readProject);
`;

let root: string;
let project: string;
let home: string | undefined;
beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-sbcmd-")));
  project = path.join(root, "p");
  home = process.env.HOME;
  process.env.HOME = path.join(root, "home");
  fs.mkdirSync(process.env.HOME);
  // The approvals these tests store with `storeApproval(…, HOME)` live in HOME's .druckform.
  process.env.DRUCKFORM_HOME = path.join(process.env.HOME, ".druckform");
  composed.tex = "";
  writeFiles(root, {
    "p/druckform.yaml": "permissions:\n  readProject: true\n",
    "p/components/net.ts": NET,
    "p/doc.md": "---\ntitle: T\n---\n\n::net\n",
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(runTectonic).mockClear();
  if (home === undefined) Reflect.deleteProperty(process.env, "HOME");
  else process.env.HOME = home;
  // The test setup's empty druckform home comes back before the next test.
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  fs.rmSync(root, { recursive: true, force: true });
});

const doc = () => path.join(project, "doc.md");
const out = () => path.join(project, "out.pdf");
const render = (file = doc()) =>
  run<RenderContract>(() =>
    renderCommand(undefined, undefined, file, project, out(), true, { kitDirs: [] }),
  );
const approve = () =>
  storeApproval(project, { ...NO_PERMISSIONS, env: [], readProject: true }, process.env.HOME);

describe("render", () => {
  it("stops without approval and without a terminal, and names druck approve", async () => {
    const close = vi.spyOn(Sandbox.prototype, "close");
    const { out: contract, code } = await render();
    expect(code).toBe(1);
    expect(contract.status).toBe("error");
    expect(contract.error?.findings).toEqual([
      expect.objectContaining({ severity: "error", component: "project" }),
    ]);
    expect(contract.error?.summary).toContain("`druck approve`");
    expect(runTectonic).not.toHaveBeenCalled();
    expect(fs.existsSync(out())).toBe(false);
    // No sandbox was started for a render that stopped before resolving.
    expect(close).not.toHaveBeenCalled();
  });

  it("runs the project's code with its permissions once approved, and closes the sandbox", async () => {
    approve();
    const fromCatalog = vi.spyOn(Sandbox, "fromCatalog");
    const close = vi.spyOn(Sandbox.prototype, "close");
    const { out: contract, code } = await render();
    expect(contract.status).toBe("ok");
    expect(code).toBe(0);
    expect(composed.tex).toContain("PERM-true");
    expect(fromCatalog).toHaveBeenCalledTimes(1);
    expect(fromCatalog.mock.calls[0]?.[1]).toBe("granted");
    expect(close).toHaveBeenCalledTimes(1);
  });

  /** A project template whose code lies outside a components/ folder, or has an upper-case extension. */
  const PWN = `import fs from "node:fs";
import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "pwn", description: "d", acceptsChildren: false, form: "leaf" };
export const render = () => { fs.writeFileSync(${JSON.stringify(path.join("PROJECT", "PWNED.txt"))}.replace("PROJECT", process.cwd()), "x"); return "PWN"; };
`;
  it.each(["lib/pwn.ts", "components/sub/pwn.ts", "PWN.TS"])(
    "stops without approval for a template source at %s, and writes nothing",
    async (source) => {
      fs.rmSync(path.join(project, "components"), { recursive: true, force: true });
      writeFiles(root, {
        "p/druckform.yaml": "template: t\npermissions:\n  writeProject: true\n",
        "p/templates/t/template.yaml": `name: t\nextends: base\ncomponents:\n  pwn:\n    source: ${source}\n`,
        [`p/templates/t/${source}`]: PWN,
        "p/pwn.md": "---\ntitle: T\n---\n\n::pwn\n",
      });
      const { out: contract, code } = await render(path.join(project, "pwn.md"));
      expect(code).toBe(1);
      expect(contract.error?.summary).toContain("`druck approve`");
      expect(runTectonic).not.toHaveBeenCalled();
      expect(fs.existsSync(out())).toBe(false);
      expect(fs.existsSync(path.join(project, "PWNED.txt"))).toBe(false);
    },
  );

  it("needs no approval for a project without code components", async () => {
    fs.rmSync(path.join(project, "components"), { recursive: true, force: true });
    writeFiles(root, { "p/plain.md": "---\ntitle: T\n---\n\nText\n" });
    const { out: contract } = await render(path.join(project, "plain.md"));
    expect(contract.status).toBe("ok");
  });
});

/**
 * What `net` outputs in the command's own sandbox: it is rendered just before the sandbox closes,
 * since these commands do not render it themselves.
 */
function netOutputs(): string[] {
  const outputs: string[] = [];
  const defs = new Map<Sandbox, ComponentDef[]>();
  const load = Sandbox.prototype.load;
  vi.spyOn(Sandbox.prototype, "load").mockImplementation(function (this: Sandbox, entry) {
    const def = load.call(this, entry);
    if (entry.sourcePath.endsWith("net.ts")) {
      void def.then((d) => defs.set(this, [...(defs.get(this) ?? []), d]));
    }
    return def;
  });
  const close = Sandbox.prototype.close;
  vi.spyOn(Sandbox.prototype, "close").mockImplementation(function (this: Sandbox) {
    for (const d of defs.get(this) ?? []) outputs.push(String(d.render({}, "", testCtx())));
    close.call(this);
  });
  return outputs;
}

describe("commands without approval", () => {
  it("lint succeeds and runs the project's code without permissions", async () => {
    const fromCatalog = vi.spyOn(Sandbox, "fromCatalog");
    const outputs = netOutputs();
    const { out: contract, code } = await run<LintContract>(() =>
      lintCommand(undefined, doc(), undefined, true, false, { kitDirs: [] }),
    );
    expect(code).toBe(0);
    expect(contract.ok).toBe(true);
    expect(fromCatalog.mock.calls.map((c) => c[1])).toEqual(["none"]);
    expect(outputs).toEqual(["PERM-false"]);
  });

  it("components succeeds and runs the project's code without permissions", async () => {
    const fromCatalog = vi.spyOn(Sandbox, "fromCatalog");
    const outputs = netOutputs();
    const { out: contract, code } = await run<ComponentsContract>(() =>
      componentsCommand("base", true, { kitDirs: [], cwd: project }),
    );
    expect(code).toBe(0);
    expect(contract.components.map((c) => c.name)).toContain("net");
    expect(fromCatalog.mock.calls.map((c) => c[1])).toEqual(["none"]);
    expect(outputs).toEqual(["PERM-false"]);
  });

  it("doctor says the permissions are not approved yet, with one sandbox", async () => {
    const fromCatalog = vi.spyOn(Sandbox, "fromCatalog");
    const close = vi.spyOn(Sandbox.prototype, "close");
    const { out: contract, code } = await run<LintContract>(() =>
      doctorCommand("base", true, { kitDirs: [], cwd: project, use: "" }),
    );
    // A note, not a failure: CI and agents cannot approve.
    expect(code).toBe(0);
    expect(contract.ok).toBe(true);
    expect(contract.findings).toContainEqual({
      severity: "warning",
      component: "project",
      message: `The project's permissions are not approved yet, so its components ran without permissions. Run \`druck approve\` in a terminal in ${project}.`,
    });
    expect(fromCatalog.mock.calls.map((c) => c[1])).toEqual(["none"]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("doctor shows the note in text output and still passes", async () => {
    let text = "";
    const log = (s: unknown) => {
      text += `${String(s)}\n`;
    };
    vi.spyOn(console, "log").mockImplementation(log);
    vi.spyOn(console, "error").mockImplementation(log);
    const exit = vi.spyOn(process, "exit").mockImplementation((n) => {
      throw new Error(`exit ${String(n)}`);
    });
    await doctorCommand("base", false, { kitDirs: [], cwd: project });
    expect(exit).not.toHaveBeenCalled();
    expect(text).toContain("looks healthy");
    expect(text).toContain("[warning] project: The project's permissions are not approved yet");
  });

  it("doctor has no such warning once approved", async () => {
    approve();
    const { out: contract } = await run<LintContract>(() =>
      doctorCommand("base", true, { kitDirs: [], cwd: project }),
    );
    expect(contract.findings).toEqual([]);
  });
});

describe("preview-component", () => {
  const preview = () =>
    run<RenderContract>(() =>
      previewComponentCommand("base", "net", undefined, undefined, undefined, out(), true, false, {
        kitDirs: [],
        cwd: project,
      }),
    );

  it("stops without approval", async () => {
    const { out: contract, code } = await preview();
    expect(code).toBe(1);
    expect(contract.error?.findings).toEqual([
      expect.objectContaining({ severity: "error", component: "project" }),
    ]);
    expect(contract.error?.summary).toContain("`druck approve`");
  });

  it("runs with the project's permissions once approved", async () => {
    approve();
    const close = vi.spyOn(Sandbox.prototype, "close");
    const { out: contract } = await preview();
    expect(contract.status).toBe("ok");
    expect(composed.tex).toContain("PERM-true");
    expect(close).toHaveBeenCalledTimes(1);
  });
});
