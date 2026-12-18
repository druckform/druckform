import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Renders read the composed LaTeX instead of compiling it.
const composed = vi.hoisted(() => ({ tex: "" }));
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn((texPath: string) => {
    composed.tex = fs.readFileSync(texPath, "utf8");
    return { ok: true, log: "" };
  }),
}));

import { approveCommand } from "../../src/commands/approve.js";
import { doctorCommand } from "../../src/commands/doctor.js";
import { lintCommand } from "../../src/commands/lint.js";
import { previewComponentCommand } from "../../src/commands/preview-component.js";
import { renderCommand } from "../../src/commands/render.js";
import {
  ApprovalError,
  type Asker,
  isApproved,
  isKitApproved,
  storeKitApproval,
} from "../../src/sandbox/approvals.js";
import { NO_PERMISSIONS, type Permissions } from "../../src/sandbox/permissions.js";
import { Sandbox } from "../../src/sandbox/sandbox.js";
import type { LintContract, RenderContract } from "../../src/sdk/types.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { installedKitProject, kitPackageJson, makeWritable } from "../helpers/installed-kit.js";
import { run } from "../helpers/run-command.js";
import { componentYaml } from "../helpers/temp-kit.js";

const nodeMajor = Number(process.versions.node.split(".")[0]);

const NET_KIT = "@acme/net-kit";
const NET = `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "net", description: "d", acceptsChildren: false, form: "leaf" };
export const render = (_p, _c, ctx) => "KITNET-" + String(ctx.permissions.network);
`;
const NETWORK: Permissions = { ...NO_PERMISSIONS, env: [], network: true };

let root: string;
let proj: string;
let kp: ReturnType<typeof installedKitProject>;

beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-approval-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
  proj = path.join(root, "proj");
  fs.mkdirSync(proj, { recursive: true });
  kp = installedKitProject(root, proj);
  composed.tex = "";
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  makeWritable(root);
  fs.rmSync(root, { recursive: true, force: true });
});

/** Installs the kit with the code component `net`, declaring `network`. */
function installNetKit(): { tgz: string; dir: string } {
  return kp.installTgz(
    NET_KIT,
    { "components/net.ts": NET },
    { alias: "netkit", permissions: { network: true } },
  );
}
const originOf = (tgz: string) => `file:${fs.realpathSync(tgz)}`;

function writeDoc(body = "::net"): string {
  const file = path.join(proj, "doc.md");
  fs.writeFileSync(file, `---\ntitle: T\nuse: [netkit]\n---\n\n${body}\n`);
  return file;
}

const render = (file: string) =>
  run<RenderContract>(() =>
    renderCommand(undefined, undefined, file, proj, path.join(root, "out.pdf"), true),
  );

describe("render with an installed kit", () => {
  it("stops without approval and without a terminal, naming the kit and druck approve", async () => {
    installNetKit();
    const { out, code } = await render(writeDoc());
    expect(code).not.toBe(0);
    expect(out.status).toBe("error");
    expect(out.error?.summary).toContain(NET_KIT);
    expect(out.error?.summary).toContain("druck approve");
    expect(composed.tex).toBe("");
  });

  it("needs no approval for a kit with only declarative components", async () => {
    kp.installTgz(
      NET_KIT,
      { "components/box.component.yaml": componentYaml("box") },
      { alias: "netkit", permissions: { network: true } },
    );
    const { out, code } = await render(writeDoc("::box"));
    expect(out.error?.summary).toBeUndefined();
    expect(code).toBe(0);
  });

  it("an approval for another origin does not count", async () => {
    installNetKit();
    storeKitApproval(NET_KIT, "https://registry.npmjs.org/", NETWORK);
    const { code, out } = await render(writeDoc());
    expect(code).not.toBe(0);
    expect(out.error?.summary).toContain("druck approve");
  });
});

describe("preview-component with an installed kit", () => {
  it("stops without approval and without a terminal", async () => {
    installNetKit();
    const { out, code } = await run<RenderContract>(() =>
      previewComponentCommand(
        "base",
        "net",
        undefined,
        undefined,
        undefined,
        path.join(root, "out.pdf"),
        true,
        false,
        { use: "netkit", cwd: proj },
      ),
    );
    expect(code).toBe(1);
    expect(out.error?.summary).toContain(NET_KIT);
    expect(out.error?.summary).toContain("druck approve");
  });
});

describe("the sandbox", () => {
  it("refuses an unapproved installed kit in granted mode", async () => {
    const { dir } = installNetKit();
    const catalog = loadCatalog({ projectFrom: proj });
    const sandbox = Sandbox.fromCatalog(catalog, "granted", proj);
    try {
      const err = await sandbox
        .load({
          sourcePath: path.join(dir, "components", "net.ts"),
          templateDir: dir,
          sourceKit: { name: NET_KIT },
        })
        .catch((e) => e);
      expect(err).toBeInstanceOf(ApprovalError);
      expect(err.message).toContain(NET_KIT);
      expect(err.message).toContain("druck approve");
    } finally {
      sandbox.close();
    }
  });
});

describe("doctor with an installed kit", () => {
  it("notes a kit that is not approved yet and still passes", async () => {
    const { tgz } = installNetKit();
    const { out, code } = await run<LintContract>(() =>
      doctorCommand("base", true, { kitDirs: [], cwd: proj }),
    );
    expect(code).toBe(0);
    expect(out.ok).toBe(true);
    expect(out.findings).toContainEqual({
      severity: "warning",
      component: "kit",
      message: `Kit '${NET_KIT}' from ${originOf(tgz)} is not approved yet, so its components ran without permissions. Run \`druck approve\` in a terminal.`,
    });
  });

  it("has no note once the kit is approved", async () => {
    const { tgz } = installNetKit();
    storeKitApproval(NET_KIT, originOf(tgz), NETWORK);
    const { out, code } = await run<LintContract>(() =>
      doctorCommand("base", true, { kitDirs: [], cwd: proj }),
    );
    expect(code).toBe(0);
    expect(JSON.stringify(out.findings)).not.toContain("not approved yet");
  });
});

describe.runIf(nodeMajor >= 26)("running kit code (Node 26)", () => {
  it("renders once the kit is approved, with its permissions", async () => {
    const { tgz } = installNetKit();
    storeKitApproval(NET_KIT, originOf(tgz), NETWORK);
    const { out, code } = await render(writeDoc());
    expect(out.error?.summary).toBeUndefined();
    expect(code).toBe(0);
    expect(composed.tex).toContain("KITNET-true");
  });

  it("lint runs the kit's code without approval", async () => {
    installNetKit();
    const { out } = await run<LintContract>(() =>
      lintCommand(undefined, writeDoc(), undefined, true),
    );
    expect(JSON.stringify(out)).not.toContain("druck approve");
    expect(out.findings.filter((f) => f.severity === "error")).toEqual([]);
  });
});

describe("druck approve", () => {
  let asked: string[];
  const asker = (answer = true): Asker => ({
    interactive: true,
    ask: async (q) => {
      asked.push(q);
      return answer;
    },
  });
  let log: string;
  beforeEach(() => {
    asked = [];
    log = "";
    vi.spyOn(console, "log").mockImplementation((s) => {
      log += `${s}\n`;
    });
    vi.spyOn(console, "error").mockImplementation((s) => {
      log += `${s}\n`;
    });
    kp = installedKitProject(root, proj, "permissions:\n  readProject: true\n");
  });

  it("approves the project and its kits in one run", async () => {
    const { tgz } = installNetKit();
    const home = process.env.DRUCKFORM_HOME;
    expect(await approveCommand({ dir: proj, asker: asker() })).toBe(0);
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain(proj);
    expect(asked[1]).toContain(`Kit '${NET_KIT}' from ${originOf(tgz)} wants to: use the network.`);
    expect(isApproved(proj, { ...NO_PERMISSIONS, env: [], readProject: true })).toBe(true);
    expect(isKitApproved(NET_KIT, originOf(tgz), NETWORK)).toBe(true);
    expect(log).not.toContain("Already approved");
    expect(process.env.DRUCKFORM_HOME).toBe(home);

    asked = [];
    log = "";
    expect(await approveCommand({ dir: proj, asker: asker() })).toBe(0);
    expect(asked).toHaveLength(0);
    expect(log).toContain("Already approved");
  });

  it("asks only for what a kit adds once the project is approved", async () => {
    // A folder kit keeps its origin when its permissions change, like a new version from npm.
    const dir = kp.installFolder(
      NET_KIT,
      { "components/net.ts": NET },
      { permissions: { network: true } },
    );
    expect(await approveCommand({ dir: proj, asker: asker() })).toBe(0);
    fs.writeFileSync(
      path.join(dir, "package.json"),
      kitPackageJson(NET_KIT, { permissions: { network: true, programs: true } }),
    );
    asked = [];
    log = "";
    expect(await approveCommand({ dir: proj, asker: asker() })).toBe(0);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/^New since your last approval: run programs/);
    expect(asked[0]).toContain("use the network; run programs");
    expect(log).not.toContain("Already approved");
  });

  it("fails when the user refuses a kit", async () => {
    installNetKit();
    let n = 0;
    const second: Asker = { interactive: true, ask: async () => n++ === 0 };
    expect(await approveCommand({ dir: proj, asker: second })).toBe(1);
    expect(log).toContain(NET_KIT);
  });
});
