import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolStatus } from "../../src/engine/probe-tools.js";
import { type RunEngineOpts, runWithEngine } from "../../src/engine/run.js";
import {
  type Asker,
  approvalsFile,
  storeApproval,
  storeKitApproval,
} from "../../src/sandbox/approvals.js";
import { parsePermissions } from "../../src/sandbox/permissions.js";
import { installedKitProject, makeWritable } from "../helpers/installed-kit.js";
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
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "run-engine-")));
  // The druckform home that belongs to the `home` the tests pass.
  process.env.DRUCKFORM_HOME = path.join(root, "home", ".druckform");
});
afterEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  makeWritable(root);
  fs.rmSync(root, { recursive: true, force: true });
});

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
    const file = approvalsFile(home);
    expect(args).toContain(`${file}:${file}:ro`);
    expect(args.filter((_, i) => args[i - 1] === "-e")).toContain("API_KEY");
  });
});

describe("runWithEngine with installed kits", () => {
  const KIT = "@acme/token-kit";
  const CODE = `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "tok", description: "d", acceptsChildren: false, form: "leaf" };
export const render = () => "TOK";
`;
  const kitPermissions = { network: true, env: ["ACME_TOKEN"] };
  const notInteractive: Asker = { interactive: false, ask: async () => false };
  const home = () => path.join(root, "home");
  const druckformHome = () => path.join(home(), ".druckform");

  async function relay(cwd: string, rawArgs: string[], paths: RunEngineOpts["paths"]) {
    const spawn = vi.fn((..._: unknown[]) => ({ status: 0 }) as never);
    const exit = vi.fn();
    const stderr = vi.fn();
    const stdout = vi.fn();
    await runWithEngine({
      engineFlag: "docker",
      rawArgs,
      paths,
      local: vi.fn(async () => {}),
      deps: {
        spawn,
        exit,
        stderr,
        stdout,
        cwd,
        env: { DRUCK_DOCKER_IMAGE: "image" },
        home: home(),
        asker: notInteractive,
      },
    });
    const args = (spawn.mock.calls[0]?.[1] ?? []) as string[];
    return {
      spawn,
      exit,
      stderr,
      stdout,
      mounts: args.filter((_, i) => args[i - 1] === "-v"),
      envs: args.filter((_, i) => args[i - 1] === "-e"),
    };
  }

  /** A project with an installed `.tgz` kit that has code and asks for network and a variable. */
  function projectWithKit() {
    const proj = path.join(root, "proj");
    fs.mkdirSync(proj, { recursive: true });
    const kp = installedKitProject(root, proj);
    const { tgz, dir } = kp.installTgz(
      KIT,
      { "components/tok.ts": CODE },
      { permissions: kitPermissions },
    );
    fs.writeFileSync(path.join(proj, "doc.md"), "---\ntitle: T\n---\n");
    return { proj, kp, dir, origin: `file:${fs.realpathSync(tgz)}` };
  }

  it("refuses to relay while an installed kit is not approved, naming it", async () => {
    const { proj } = projectWithKit();
    const { spawn, exit, stderr } = await relay(proj, ["render", "doc.md"], { in: "doc.md" });
    expect(spawn).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
    const text = stderr.mock.calls.join("");
    expect(text).toContain(`Kit '${KIT}'`);
    expect(text).toContain("druck approve");
  });

  it("prints the kit refusal as the JSON error contract with --json", async () => {
    const { proj } = projectWithKit();
    const { spawn, exit, stdout } = await relay(proj, ["render", "doc.md", "--json"], {
      in: "doc.md",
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
    expect(contract.error.summary).toContain(`Kit '${KIT}'`);
  });

  it("relays an approved kit with its cache folder, the druckform home and its env names", async () => {
    const { proj, dir, origin } = projectWithKit();
    storeKitApproval(KIT, origin, parsePermissions(kitPermissions, "x"), home());
    const { spawn, exit, mounts, envs } = await relay(proj, ["render", "doc.md"], {
      in: "doc.md",
    });
    expect(spawn).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(0);
    const approvals = approvalsFile(home());
    expect(mounts).toContain(`${dir}:${dir}:ro`);
    expect(mounts).toContain(`${approvals}:${approvals}:ro`);
    expect(envs).toContain(`DRUCKFORM_HOME=${druckformHome()}`);
    expect(envs).toContain("ACME_TOKEN");
  });

  it("mounts a folder kit read-only", async () => {
    const proj = path.join(root, "proj");
    fs.mkdirSync(proj, { recursive: true });
    const kp = installedKitProject(root, proj);
    const dir = kp.installFolder("@me/draft-kit", {});
    fs.writeFileSync(path.join(proj, "doc.md"), "");
    const { spawn, mounts } = await relay(proj, ["render", "doc.md"], { in: "doc.md" });
    expect(spawn).toHaveBeenCalledOnce();
    expect(mounts).toContain(`${dir}:${dir}:ro`);
  });

  it("outside a project, mounts the user-wide list, its lockfile and its kits", async () => {
    const dfHome = druckformHome();
    fs.mkdirSync(dfHome, { recursive: true });
    const kp = installedKitProject(root, dfHome);
    const { dir } = kp.installTgz("@acme/plain-kit", {});
    fs.renameSync(path.join(dfHome, "druckform.yaml"), path.join(dfHome, "kits.yaml"));
    fs.renameSync(path.join(dfHome, "druckform.lock"), path.join(dfHome, "kits.lock"));
    const work = path.join(root, "work");
    writeFiles(work, { "doc.md": "" });
    const { spawn, mounts } = await relay(work, ["render", "doc.md"], { in: "doc.md" });
    expect(spawn).toHaveBeenCalledOnce();
    const list = path.join(dfHome, "kits.yaml");
    const lock = path.join(dfHome, "kits.lock");
    expect(mounts).toEqual(
      expect.arrayContaining([`${list}:${list}:ro`, `${lock}:${lock}:ro`, `${dir}:${dir}:ro`]),
    );
  });

  it("leaves a kit that is not installed to the container to report", async () => {
    const { proj, dir } = projectWithKit();
    makeWritable(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    const { spawn } = await relay(proj, ["render", "doc.md"], { in: "doc.md" });
    expect(spawn).toHaveBeenCalledOnce();
  });
});

describe("runWithEngine with the prepared LaTeX image", () => {
  const NOTE =
    "The LaTeX packages of your kits are not prepared for Docker; this render downloads them. Run druck kit install to prepare them.\n";
  const ok = { status: 0, stdout: "sha256:base\n", stderr: "" };

  /** A project whose kit lists `latex` (a kit without code needs no approval). */
  async function relay(latex: string[], derivedExists: boolean) {
    const proj = path.join(root, "proj");
    fs.mkdirSync(proj, { recursive: true });
    installedKitProject(root, proj).installTgz("@acme/plain-kit", {}, { latex });
    fs.writeFileSync(path.join(proj, "doc.md"), "---\ntitle: T\n---\n");
    const spawn = vi.fn((..._: unknown[]) => ({ status: 0 }) as never);
    const run = vi.fn((_cmd: string, args: string[]) => {
      const derived = args.at(-1)?.startsWith("druckform-latex:") === true;
      return derived && !derivedExists ? { ...ok, status: 1 } : ok;
    });
    const stderr = vi.fn();
    await runWithEngine({
      engineFlag: "docker",
      rawArgs: ["render", "--in", "doc.md"],
      paths: { in: "doc.md" },
      local: vi.fn(async () => {}),
      deps: {
        spawn,
        run,
        exit: () => {},
        stderr,
        cwd: proj,
        env: { DRUCK_DOCKER_IMAGE: "image" },
        home: path.join(root, "home"),
      },
    });
    const args = (spawn.mock.calls[0]?.[1] ?? []) as string[];
    return { args, run, stderr };
  }

  it("runs the prepared image instead of the base image", async () => {
    const { args, run, stderr } = await relay(["tikz-cd"], true);
    const image = args.find((a) => a.startsWith("druckform-latex:"));
    expect(image).toMatch(/^druckform-latex:[0-9a-f]{16}$/);
    expect(args).not.toContain("image");
    expect(run).toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });

  it("runs the base image and notes once when the prepared image is missing", async () => {
    const { args, stderr } = await relay(["tikz-cd"], false);
    expect(args).toContain("image");
    expect(args.some((a) => a.startsWith("druckform-latex:"))).toBe(false);
    expect(stderr.mock.calls.filter(([s]) => s === NOTE)).toHaveLength(1);
  });

  it("makes no Docker call and prints no note without LaTeX packages", async () => {
    const { args, run, stderr } = await relay([], false);
    expect(args).toContain("image");
    expect(run).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });
});
