import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { x as extract, t as listTar } from "tar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitNew } from "../../src/kit/author/new.js";
import { kitPack } from "../../src/kit/author/pack.js";
import { kitAdd } from "../../src/kit/install/commands.js";
import type { Asker } from "../../src/sandbox/approvals.js";
import { makeWritable } from "../helpers/installed-kit.js";
import { writeFiles } from "../helpers/temp-kit.js";

const NAME = "@acme/box-kit";
const NOT_A_TERMINAL: Asker = {
  interactive: false,
  ask: () => Promise.reject(new Error("must not ask")),
};

let root: string;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-pack-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  makeWritable(root);
  fs.rmSync(root, { recursive: true, force: true });
});

/** A kit made by `kitNew`, in `<root>/box-kit`. */
function newKit(): string {
  kitNew({ name: NAME, skill: false, cwd: root });
  return path.join(root, "box-kit");
}

function editPackage(dir: string, edit: (pkg: Record<string, unknown>) => void): void {
  const file = path.join(dir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  edit(pkg);
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2));
}

function pkgJson(name: string, deps: Record<string, string> = {}): string {
  return JSON.stringify({ name, version: "1.0.0", dependencies: deps });
}

/**
 * Installs dependencies as pnpm lays them out: `left-pad-local` (which needs `pad-core`) as a
 * production dependency, `dev-tool` as a development dependency.
 */
function installDeps(dir: string): void {
  editPackage(dir, (pkg) => {
    pkg.dependencies = { "left-pad-local": "file:../left-pad-local" };
    pkg.devDependencies = { "dev-tool": "^1.0.0" };
  });
  const nm = path.join(dir, "node_modules");
  const store = path.join(nm, ".pnpm");
  writeFiles(path.join(store, "left-pad-local@1.0.0", "node_modules", "left-pad-local"), {
    "package.json": pkgJson("left-pad-local", { "pad-core": "^1.0.0" }),
    "index.js": "module.exports = (s) => s.padStart(2);\n",
  });
  writeFiles(path.join(store, "pad-core@1.0.0", "node_modules", "pad-core"), {
    "package.json": pkgJson("pad-core"),
    "index.js": "module.exports = {};\n",
  });
  fs.symlinkSync(
    "../../pad-core@1.0.0/node_modules/pad-core",
    path.join(store, "left-pad-local@1.0.0", "node_modules", "pad-core"),
  );
  fs.symlinkSync(
    ".pnpm/left-pad-local@1.0.0/node_modules/left-pad-local",
    path.join(nm, "left-pad-local"),
  );
  writeFiles(path.join(nm, "dev-tool"), {
    "package.json": pkgJson("dev-tool"),
    "index.js": "module.exports = {};\n",
  });
  fs.mkdirSync(path.join(nm, ".bin"));
  fs.symlinkSync("../dev-tool/index.js", path.join(nm, ".bin", "dev-tool"));
}

function entries(tgz: string): string[] {
  const paths: string[] = [];
  listTar({ file: tgz, sync: true, onReadEntry: (e) => paths.push(e.path) });
  return paths;
}

function packedPackage(tgz: string): Record<string, unknown> {
  const out = fs.mkdtempSync(path.join(root, "unpacked-"));
  extract({ file: tgz, cwd: out, sync: true });
  return JSON.parse(fs.readFileSync(path.join(out, "package", "package.json"), "utf8"));
}

describe("kitPack", () => {
  it("packs the published files and the production dependencies", async () => {
    const dir = newKit();
    installDeps(dir);
    const result = await kitPack({ dir });
    expect(result.file).toBe(path.join(dir, "box-kit-0.1.0.tgz"));
    expect(result.size).toBe(fs.statSync(result.file).size);
    const list = entries(result.file);
    expect(list.every((e) => e.startsWith("package/"))).toBe(true);
    expect(list).toContain("package/package.json");
    expect(list).toContain("package/README.md");
    expect(list).toContain("package/kit.yaml");
    expect(list).toContain("package/components/box-box.ts");
    expect(list).toContain("package/node_modules/left-pad-local/index.js");
    expect(list).toContain("package/node_modules/pad-core/index.js");
    expect(list.some((e) => e.startsWith("package/node_modules/dev-tool"))).toBe(false);
    expect(list.some((e) => e.startsWith("package/node_modules/.bin"))).toBe(false);
    expect(list.some((e) => e.startsWith("package/node_modules/.pnpm"))).toBe(false);
    expect(list).not.toContain("package/example.md");
    expect(list).toEqual([...list].sort());
    expect(result.files).toBe(list.filter((e) => !e.endsWith("/")).length);
    expect(packedPackage(result.file).bundleDependencies).toEqual(["left-pad-local"]);

    const proj = path.join(root, "proj");
    writeFiles(proj, { "druckform.yaml": "template: report\n" });
    expect(
      await kitAdd(`file:${result.file}`, { global: false, cwd: proj, asker: NOT_A_TERMINAL }),
    ).toBe(0);
  });

  it("refuses a dependency that is not installed and leaves no file", async () => {
    const dir = newKit();
    editPackage(dir, (pkg) => {
      pkg.dependencies = { x: "^1.0.0" };
    });
    await expect(kitPack({ dir })).rejects.toThrow(
      `Dependency 'x' is not installed in ${dir}. Run your package manager's install first.`,
    );
    expect(fs.readdirSync(dir).filter((f) => f.endsWith(".tgz"))).toEqual([]);
  });

  it("refuses a dependency whose folder links outside itself", async () => {
    const dir = newKit();
    installDeps(dir);
    const real = path.join(dir, "node_modules", ".pnpm", "pad-core@1.0.0", "node_modules");
    fs.symlinkSync("../../../../kit.yaml", path.join(real, "pad-core", "leak.yaml"));
    await expect(kitPack({ dir })).rejects.toThrow(/'pad-core'.*'leak\.yaml'.*outside/);
    expect(fs.readdirSync(dir).filter((f) => f.endsWith(".tgz"))).toEqual([]);
  });

  it("stops on the errors of check", async () => {
    const dir = newKit();
    fs.writeFileSync(path.join(dir, "kit.yaml"), "page: {}\n");
    await expect(kitPack({ dir })).rejects.toThrow(/unknown key 'page'/);
    expect(fs.readdirSync(dir).filter((f) => f.endsWith(".tgz"))).toEqual([]);
  });

  it("writes kit.tgz into a skill folder", async () => {
    const dir = newKit();
    const skill = path.join(root, "skill");
    const result = await kitPack({ dir, skill });
    expect(result.file).toBe(path.join(skill, "kit.tgz"));
    expect(fs.existsSync(result.file)).toBe(true);
  });

  it("writes to --out", async () => {
    const dir = newKit();
    const out = path.join(root, "dist", "kit.tgz");
    expect((await kitPack({ dir, out })).file).toBe(out);
    expect(fs.existsSync(out)).toBe(true);
  });

  it("refuses --out and --skill together", async () => {
    const dir = newKit();
    await expect(kitPack({ dir, out: path.join(root, "a.tgz"), skill: root })).rejects.toThrow(
      "Use --out or --skill, not both.",
    );
  });
});

describe("druck kit pack", () => {
  it("prints the path, size and file count", () => {
    const dir = newKit();
    const cli = path.resolve(import.meta.dirname, "../../dist/cli.js");
    const r = spawnSync(process.execPath, [cli, "kit", "pack", dir], {
      encoding: "utf8",
      env: { ...process.env, DRUCKFORM_HOME: path.join(root, "home") },
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(
      new RegExp(`Packed ${path.join(dir, "box-kit-0.1.0.tgz")} \\(\\d+ bytes, \\d+ files\\)\\.`),
    );
  });
});
