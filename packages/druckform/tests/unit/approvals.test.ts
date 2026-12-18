import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../../src/project/project.js";
import {
  ApprovalError,
  type Asker,
  approvalsFile,
  ensureProjectApproved,
  isApproved,
  needsApproval,
  projectHasCode,
  storeApproval,
  terminalAsker,
} from "../../src/sandbox/approvals.js";
import { NO_PERMISSIONS, type Permissions } from "../../src/sandbox/permissions.js";

let root: string;
let home: string;
let proj: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-approvals-"));
  home = path.join(root, "home");
  proj = path.join(root, "proj");
  fs.mkdirSync(home);
  fs.mkdirSync(proj);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const perms = (over: Partial<Permissions> = {}): Permissions => ({
  ...NO_PERMISSIONS,
  env: [],
  ...over,
});
const project = (permissions: Permissions): Project => ({
  dir: proj,
  file: path.join(proj, "druckform.yaml"),
  permissions,
});
function asker(interactive: boolean, answer = true): Asker & { ask: ReturnType<typeof vi.fn> } {
  return { interactive, ask: vi.fn(async () => answer) };
}
function addCode(rel = "components/x.ts"): void {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), "export default {};");
}

describe("stored approvals", () => {
  it("covers the same and smaller lists, not larger ones", () => {
    storeApproval(proj, perms({ network: true, readProject: true, env: ["A", "B"] }), home);
    expect(
      isApproved(proj, perms({ network: true, readProject: true, env: ["A", "B"] }), home),
    ).toBe(true);
    expect(isApproved(proj, perms({ network: true, env: ["A"] }), home)).toBe(true);
    expect(isApproved(proj, perms({ network: true, programs: true }), home)).toBe(false);
    expect(isApproved(proj, perms({ env: ["C"] }), home)).toBe(false);
  });

  it("keys by real path", () => {
    storeApproval(proj, perms({ network: true }), home);
    const link = path.join(root, "link");
    fs.symlinkSync(proj, link);
    expect(isApproved(link, perms({ network: true }), home)).toBe(true);
  });

  it("writes YAML under <home>/.druckform/approvals.yaml", () => {
    storeApproval(proj, perms({ network: true }), home);
    expect(approvalsFile(home)).toBe(path.join(home, ".druckform", "approvals.yaml"));
    expect(fs.readFileSync(approvalsFile(home), "utf8")).toContain("network: true");
  });

  it("treats a missing file as nothing approved and an invalid one as an error", () => {
    expect(isApproved(proj, perms({ network: true }), home)).toBe(false);
    fs.mkdirSync(path.join(home, ".druckform"));
    fs.writeFileSync(approvalsFile(home), "projects: [unclosed\n  - : :");
    expect(() => isApproved(proj, perms({ network: true }), home)).toThrow(ApprovalError);
    expect(() => isApproved(proj, perms({ network: true }), home)).toThrow(approvalsFile(home));
  });
});

describe("projectHasCode", () => {
  it("sees code in components/ and templates/*/components/, skipping hidden and yaml files", () => {
    expect(projectHasCode(project(NO_PERMISSIONS))).toBe(false);
    addCode("components/a.yaml");
    addCode("components/.tmp.mjs");
    expect(projectHasCode(project(NO_PERMISSIONS))).toBe(false);
    addCode("templates/t/components/b.js");
    expect(projectHasCode(project(NO_PERMISSIONS))).toBe(true);
  });

  it.each([
    "templates/t/lib/x.ts",
    "templates/t/components/sub/x.js",
    "templates/t/X.TS",
    "components/deep/er/x.Mjs",
  ])("sees code anywhere below components/ and templates/: %s", (rel) => {
    addCode(rel);
    expect(projectHasCode(project(NO_PERMISSIONS))).toBe(true);
  });

  it("skips hidden folders, node_modules and files outside components/ and templates/", () => {
    addCode("templates/t/node_modules/dep/index.js");
    addCode("components/.cache/x.ts");
    addCode("templates/.old/x.ts");
    addCode("scripts/build.ts");
    addCode("x.ts");
    expect(projectHasCode(project(NO_PERMISSIONS))).toBe(false);
  });
});

describe("ensureProjectApproved", () => {
  it("no code, no approval", async () => {
    const p = project(perms({ network: true }));
    addCode("components/a.yaml");
    const a = asker(true);
    expect(needsApproval(p, home)).toBe(false);
    await ensureProjectApproved(p, a, home);
    expect(a.ask).not.toHaveBeenCalled();
  });

  it("without a terminal, names the folder, the permissions and the command", async () => {
    addCode();
    const p = project(perms({ network: true, programs: true }));
    const err = await ensureProjectApproved(p, asker(false), home).catch((e) => e);
    expect(err).toBeInstanceOf(ApprovalError);
    expect(err.message).toContain(proj);
    expect(err.message).toContain("use the network");
    expect(err.message).toContain("run programs");
    expect(err.message).toContain(`Run \`druck approve\` in a terminal in ${proj}`);
  });

  it("stores an approval the user gives", async () => {
    addCode();
    const p = project(perms({ network: true }));
    const a = asker(true, true);
    await ensureProjectApproved(p, a, home);
    expect(a.ask.mock.calls[0]?.[0]).toContain(`Allow these permissions for ${proj}? [y/N] `);
    expect(needsApproval(p, home)).toBe(false);
  });

  it("throws when the user refuses", async () => {
    addCode();
    await expect(
      ensureProjectApproved(project(perms({ network: true })), asker(true, false), home),
    ).rejects.toThrow("Permissions not approved; nothing was rendered.");
    expect(fs.existsSync(approvalsFile(home))).toBe(false);
  });
});

describe("terminalAsker", () => {
  const io = () => {
    const input = new PassThrough();
    const output = new PassThrough();
    output.resume();
    return { input, output, terminal: true };
  };

  it("answers yes for y", async () => {
    const t = io();
    const answer = terminalAsker(t).ask("? ");
    t.input.write("y\n");
    expect(await answer).toBe(true);
  });

  it("answers no on Ctrl-D (the input ends)", async () => {
    const t = io();
    const answer = terminalAsker(t).ask("? ");
    t.input.end();
    expect(await answer).toBe(false);
  });

  it("answers no on Ctrl-C", async () => {
    const t = io();
    const answer = terminalAsker(t).ask("? ");
    t.input.write("\x03");
    expect(await answer).toBe(false);
  });
});

describe("approvalsFile without a home", () => {
  it("lives in the druckform home", () => {
    process.env.DRUCKFORM_HOME = "/tmp/dfh";
    try {
      expect(approvalsFile()).toBe(path.join("/tmp/dfh", "approvals.yaml"));
    } finally {
      Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
    }
  });
});
