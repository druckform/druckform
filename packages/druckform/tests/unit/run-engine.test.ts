import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolStatus } from "../../src/engine/probe-tools.js";
import { type RunEngineOpts, runWithEngine } from "../../src/engine/run.js";
import { type Asker, approvalsFile, storeApproval } from "../../src/sandbox/approvals.js";
import { parsePermissions } from "../../src/sandbox/permissions.js";
import { writeFiles } from "../helpers/temp-kit.js";

const allFound: ToolStatus[] = [
  { tool: "tectonic", found: true },
  { tool: "rsvg-convert", found: true },
  { tool: "mmdc", found: true },
  { tool: "java", found: true },
];
const missing: ToolStatus[] = [...allFound.slice(0, 3), { tool: "java", found: false }];

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "run-engine-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("runWithEngine", () => {
  it("runs the local handler when engine resolves local (forced)", async () => {
    const local = vi.fn(async () => {});
    const spawn = vi.fn();
    // An existing document and a missing tool: only the flag keeps it local.
    writeFiles(root, { "d.md": "" });
    await runWithEngine({
      engineFlag: "local",
      rawArgs: ["render", "--engine", "local", "--in", "d.md", "--out", "o.pdf"],
      paths: { in: "d.md", out: "o.pdf" },
      local,
      deps: { probe: () => missing, spawn, exit: () => {}, cwd: root, env: {} },
    });
    expect(local).toHaveBeenCalledOnce();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("relays to docker (stripping --engine) and exits with its code when auto detects a missing tool", async () => {
    const local = vi.fn(async () => {});
    const spawn = vi.fn(() => ({ status: 0 }) as never);
    const exit = vi.fn();
    writeFiles(root, { "d.md": "" });
    await runWithEngine({
      engineFlag: undefined, // auto
      rawArgs: ["render", "--in", "d.md", "--out", "o.pdf"],
      paths: { in: "d.md", out: "o.pdf" },
      local,
      deps: { probe: () => missing, spawn, exit, cwd: root, env: {} },
    });
    expect(local).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenCalledOnce();
    const [cmd, args] = spawn.mock.calls[0] as [string, string[]];
    expect(cmd).toBe("docker");
    expect(args).not.toContain("--engine");
    expect(args.slice(-5)).toEqual(["render", "--in", "d.md", "--out", "o.pdf"]);
    expect(exit).toHaveBeenCalledWith(0);
  });
});

describe("runWithEngine with the Docker engine", () => {
  /** Runs with `--engine docker`; gives the mounts and the arguments after the image name. */
  async function relay(cwd: string, rawArgs: string[], paths: RunEngineOpts["paths"]) {
    const local = vi.fn(async () => {});
    const spawn = vi.fn((..._: unknown[]) => ({ status: 0 }) as never);
    await runWithEngine({
      engineFlag: "docker",
      rawArgs,
      paths,
      local,
      deps: {
        spawn,
        exit: () => {},
        cwd,
        env: { DRUCK_DOCKER_IMAGE: "image" },
        home: path.join(root, "home"),
      },
    });
    const args = (spawn.mock.calls[0]?.[1] ?? []) as string[];
    return {
      local,
      spawn,
      mounts: args.filter((_, i) => args[i - 1] === "-v"),
      passthrough: args.slice(args.indexOf("image") + 1),
    };
  }
  const mount = (dir: string) => `${dir}:${dir}`;

  it("mounts the project of a document in a subfolder under the same path", async () => {
    writeFiles(root, { "offers/druckform.yaml": "", "offers/2026/offer.md": "", "other/x": "" });
    const project = path.join(root, "offers");
    const year = path.join(project, "2026");
    const inYear = await relay(year, ["render", "offer.md"], {
      in: "offer.md",
      out: "offer.pdf",
      assets: ".",
    });
    expect(inYear.mounts).toEqual([mount(year), mount(project)]);

    const other = path.join(root, "other");
    const fromOther = await relay(other, ["render", "../offers/2026/offer.md"], {
      in: "../offers/2026/offer.md",
    });
    expect(fromOther.mounts).toEqual([mount(other), mount(year), mount(project)]);
  });

  it("looks for the project from the document, not from the current folder", async () => {
    writeFiles(root, { "offers/druckform.yaml": "", "other/letter.md": "" });
    const { mounts } = await relay(path.join(root, "offers"), ["render", "../other/letter.md"], {
      in: "../other/letter.md",
    });
    expect(mounts).toEqual([mount(path.join(root, "offers")), mount(path.join(root, "other"))]);
  });

  it("looks for the project from the current folder without a document", async () => {
    writeFiles(root, {
      "druckform.yaml": "style: brand/brand.yaml\n",
      "brand/brand.yaml": "",
      "drafts/x": "",
    });
    const cwd = path.join(root, "drafts");
    const { mounts } = await relay(cwd, ["preview-component"], { out: "p.pdf" });
    expect(mounts).toEqual([mount(cwd), mount(root), mount(path.join(root, "brand"))]);
  });

  it("mounts nothing more outside a project", async () => {
    writeFiles(root, { "offer.md": "" });
    const { mounts } = await relay(root, ["render", "offer.md"], { in: "offer.md" });
    expect(mounts).toEqual([mount(root)]);
  });

  it("leaves a missing document to the local command", async () => {
    const { local, spawn } = await relay(root, ["render", "gone/offer.md"], {
      in: "gone/offer.md",
      out: "gone/offer.pdf",
      assets: "gone",
    });
    expect(local).toHaveBeenCalledOnce();
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each([
    [["render", "offer.md"]],
    [["render", "--in", "offer.md", "--out", "offer.pdf", "--json"]],
  ])("passes the user's own arguments on: %j", async (rawArgs) => {
    writeFiles(root, { "druckform.yaml": "", "offer.md": "" });
    const paths = { in: "offer.md", out: "offer.pdf", assets: "." };
    const { passthrough } = await relay(root, [...rawArgs, "--engine", "docker"], paths);
    expect(passthrough).toEqual(rawArgs);
  });
});

describe("runWithEngine approval before relaying", () => {
  const projectYaml = "permissions:\n  network: true\n  env: [API_KEY]\n";
  const notInteractive: Asker = { interactive: false, ask: async () => false };

  async function relay(cwd: string, rawArgs: string[], paths: RunEngineOpts["paths"]) {
    const local = vi.fn(async () => {});
    const spawn = vi.fn((..._: unknown[]) => ({ status: 0 }) as never);
    const exit = vi.fn();
    const stderr = vi.fn();
    const stdout = vi.fn();
    await runWithEngine({
      engineFlag: "docker",
      rawArgs,
      paths,
      local,
      deps: {
        spawn,
        exit,
        stderr,
        stdout,
        cwd,
        env: { DRUCK_DOCKER_IMAGE: "image" },
        home: path.join(root, "home"),
        asker: notInteractive,
      },
    });
    const args = (spawn.mock.calls[0]?.[1] ?? []) as string[];
    return { local, spawn, exit, stderr, stdout, args };
  }

  it("refuses to relay a render whose project permissions are not approved", async () => {
    writeFiles(root, {
      "druckform.yaml": projectYaml,
      "components/c.ts": "",
      "offer.md": "",
    });
    const { local, spawn, exit, stderr } = await relay(root, ["render", "offer.md"], {
      in: "offer.md",
    });
    expect(spawn).not.toHaveBeenCalled();
    expect(local).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr.mock.calls.join("")).toContain("druck approve");
  });

  it("prints the refusal as the JSON error contract with --json", async () => {
    writeFiles(root, { "druckform.yaml": projectYaml, "components/c.ts": "", "offer.md": "" });
    const { spawn, exit, stdout } = await relay(root, ["render", "offer.md", "--json"], {
      in: "offer.md",
    });
    expect(spawn).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
    const contract = JSON.parse(stdout.mock.calls.map((c) => String(c[0])).join(""));
    expect(contract).toMatchObject({
      schemaVersion: "1",
      status: "error",
      pdf: null,
      error: {
        findings: [expect.objectContaining({ severity: "error", component: "project" })],
      },
    });
    expect(contract.error.summary).toContain("druck approve");
  });

  it("refuses to relay a preview-component found from the current folder", async () => {
    writeFiles(root, { "druckform.yaml": projectYaml, "components/c.ts": "" });
    const { spawn, exit } = await relay(root, ["preview-component"], { out: "p.pdf" });
    expect(spawn).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it.each(["templates/t/lib/c.ts", "templates/t/C.TS"])(
    "refuses to relay, then forwards the env names once approved, for code at %s",
    async (code) => {
      writeFiles(root, { "druckform.yaml": projectYaml, [code]: "", "offer.md": "" });
      const refused = await relay(root, ["render", "offer.md"], { in: "offer.md" });
      expect(refused.spawn).not.toHaveBeenCalled();
      expect(refused.exit).toHaveBeenCalledWith(1);
      expect(refused.stderr.mock.calls.join("")).toContain("druck approve");
      const home = path.join(root, "home");
      storeApproval(root, parsePermissions({ network: true, env: ["API_KEY"] }, "x"), home);
      const { spawn, args } = await relay(root, ["render", "offer.md"], { in: "offer.md" });
      expect(spawn).toHaveBeenCalledOnce();
      expect(args.filter((_, i) => args[i - 1] === "-e")).toContain("API_KEY");
    },
  );

  it("relays an approved project with the approvals file and its env names", async () => {
    writeFiles(root, {
      "druckform.yaml": projectYaml,
      "components/c.ts": "",
      "offer.md": "",
    });
    const home = path.join(root, "home");
    storeApproval(root, parsePermissions({ network: true, env: ["API_KEY"] }, "x"), home);
    const { spawn, exit, args } = await relay(root, ["render", "offer.md"], { in: "offer.md" });
    expect(spawn).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(0);
    expect(args).toContain(`${approvalsFile(home)}:/root/.druckform/approvals.yaml:ro`);
    expect(args.filter((_, i) => args[i - 1] === "-e")).toContain("API_KEY");
  });
});
