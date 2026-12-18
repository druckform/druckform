import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { load } from "js-yaml";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KitEntry } from "../../src/kit/loader.js";
import type { Project } from "../../src/project/project.js";
import {
  ApprovalError,
  type Asker,
  approvalsFile,
  ensureKitsApproved,
  ensureProjectApproved,
  isApproved,
  isKitApproved,
  kitApprovalKey,
  kitsNeedingApproval,
  needsApproval,
  projectHasCode,
  storeApproval,
  storeKitApproval,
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

const NPM = "https://registry.npmjs.org/";
const EVIL = "git+https://evil/x.git";
function kit(
  name: string,
  permissions: Permissions,
  install: KitEntry["install"] | null = { origin: NPM, source: "npm", hasCode: true },
): KitEntry {
  return {
    name,
    dir: path.join(root, name),
    permissions,
    config: {},
    templates: new Map(),
    ...(install ? { install } : {}),
  } as KitEntry;
}

describe("kit approvals", () => {
  it("are keyed by name and origin", () => {
    expect(kitApprovalKey("@a/x-kit", NPM)).toBe(`@a/x-kit ${NPM}`);
  });

  it("storeApproval keeps kits", () => {
    storeKitApproval("@a/x-kit", NPM, perms({ network: true }), home);
    storeApproval(proj, perms({ readProject: true }), home);
    expect(isKitApproved("@a/x-kit", NPM, perms({ network: true }), home)).toBe(true);
    expect(isApproved(proj, perms({ readProject: true }), home)).toBe(true);
    const doc = load(fs.readFileSync(approvalsFile(home), "utf8")) as Record<string, unknown>;
    expect(Object.keys(doc).sort()).toEqual(["kits", "projects"]);
  });

  it("storeKitApproval keeps projects and other keys", () => {
    fs.mkdirSync(path.join(home, ".druckform"));
    fs.writeFileSync(approvalsFile(home), "later: { kept: true }\n");
    storeApproval(proj, perms({ readProject: true }), home);
    storeKitApproval("@a/x-kit", NPM, perms({ network: true }), home);
    expect(isApproved(proj, perms({ readProject: true }), home)).toBe(true);
    const doc = load(fs.readFileSync(approvalsFile(home), "utf8")) as Record<string, unknown>;
    expect(doc.later).toEqual({ kept: true });
  });

  it("same name, other origin is not approved", () => {
    storeKitApproval("@a/x-kit", NPM, perms({ network: true }), home);
    expect(isKitApproved("@a/x-kit", EVIL, perms({ network: true }), home)).toBe(false);
    expect(isKitApproved("@a/other-kit", NPM, perms({ network: true }), home)).toBe(false);
  });

  it("update dropping a permission is covered; adding network is not", () => {
    storeKitApproval("@a/x-kit", NPM, perms({ network: true, env: ["TOKEN"] }), home);
    expect(isKitApproved("@a/x-kit", NPM, perms({ env: ["TOKEN"] }), home)).toBe(true);
    storeKitApproval("@b/y-kit", NPM, perms({ readProject: true }), home);
    expect(isKitApproved("@b/y-kit", NPM, perms({ readProject: true, network: true }), home)).toBe(
      false,
    );
  });

  it("reads a 3a file without kits:, and names the file when kits: is malformed", () => {
    fs.mkdirSync(path.join(home, ".druckform"));
    fs.writeFileSync(approvalsFile(home), "projects: {}\n");
    expect(isKitApproved("@a/x-kit", NPM, perms({ network: true }), home)).toBe(false);
    fs.writeFileSync(approvalsFile(home), "kits: [a, b]\n");
    expect(() => isKitApproved("@a/x-kit", NPM, perms({ network: true }), home)).toThrow(
      ApprovalError,
    );
    expect(() => isKitApproved("@a/x-kit", NPM, perms({ network: true }), home)).toThrow(
      approvalsFile(home),
    );
    fs.writeFileSync(approvalsFile(home), `kits:\n  "@a/x-kit ${NPM}": { bogus: true }\n`);
    expect(() => isKitApproved("@a/x-kit", NPM, perms({ network: true }), home)).toThrow(
      approvalsFile(home),
    );
  });
});

describe("kitsNeedingApproval", () => {
  it("only installed kits with code that grant something and are not approved", () => {
    const net = perms({ network: true });
    const kits = [
      kit("@a/code-kit", net),
      kit("@a/bundled-kit", net, null),
      kit("@a/yaml-kit", net, { origin: NPM, source: "npm", hasCode: false }),
      kit("@a/plain-kit", perms()),
      kit("@a/done-kit", net),
    ];
    storeKitApproval("@a/done-kit", NPM, net, home);
    expect(kitsNeedingApproval(kits, home).map((k) => k.name)).toEqual(["@a/code-kit"]);
  });
});

describe("ensureKitsApproved", () => {
  it("asks per kit and stores each approval", async () => {
    const a = asker(true, true);
    await ensureKitsApproved(
      [kit("@a/x-kit", perms({ network: true })), kit("@b/y-kit", perms({ programs: true }))],
      a,
      home,
    );
    expect(a.ask).toHaveBeenCalledTimes(2);
    expect(a.ask.mock.calls[0]?.[0]).toBe(
      `Kit '@a/x-kit' from ${NPM} wants to: use the network. Allow? [y/N] `,
    );
    expect(isKitApproved("@a/x-kit", NPM, perms({ network: true }), home)).toBe(true);
    expect(isKitApproved("@b/y-kit", NPM, perms({ programs: true }), home)).toBe(true);
  });

  it("an update adding network names only what is new, then the full list (Review Focus 5)", async () => {
    storeKitApproval("@a/x-kit", NPM, perms({ readProject: true }), home);
    const a = asker(true, true);
    await ensureKitsApproved(
      [kit("@a/x-kit", perms({ readProject: true, network: true }))],
      a,
      home,
    );
    expect(a.ask.mock.calls[0]?.[0]).toBe(
      [
        "New since your last approval: use the network",
        `Kit '@a/x-kit' from ${NPM} wants to: use the network; read the files of the project folder. Allow? [y/N] `,
      ].join("\n"),
    );
  });

  it("an update dropping a permission does not ask (Review Focus 5)", async () => {
    storeKitApproval("@a/x-kit", NPM, perms({ readProject: true, network: true }), home);
    const a = asker(true, true);
    await ensureKitsApproved([kit("@a/x-kit", perms({ network: true }))], a, home);
    expect(a.ask).not.toHaveBeenCalled();
  });

  it("without a terminal names the kit, origin, permissions and druck approve", async () => {
    const err = await ensureKitsApproved(
      [kit("@a/x-kit", perms({ network: true }))],
      undefined,
      home,
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ApprovalError);
    expect(err.message).toBe(
      `Kit '@a/x-kit' from ${NPM} wants to: use the network, which you have not approved. Run druck approve in a terminal.`,
    );
  });

  it("without a terminal lists several kits, one per line", async () => {
    const err = await ensureKitsApproved(
      [kit("@a/x-kit", perms({ network: true })), kit("@b/y-kit", perms({ programs: true }))],
      asker(false),
      home,
    ).catch((e) => e);
    expect(err.message.split("\n")).toEqual([
      `Kit '@a/x-kit' from ${NPM} wants to: use the network, which you have not approved.`,
      `Kit '@b/y-kit' from ${NPM} wants to: run programs: it can do anything you can, the other permissions limit nothing, which you have not approved.`,
      "Run druck approve in a terminal.",
    ]);
  });

  it("a refusal stores nothing and throws", async () => {
    await expect(
      ensureKitsApproved([kit("@a/x-kit", perms({ network: true }))], asker(true, false), home),
    ).rejects.toThrow(ApprovalError);
    expect(fs.existsSync(approvalsFile(home))).toBe(false);
  });
});
