import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createSync as createTar } from "tar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitListCommand } from "../../src/commands/kit-list.js";
import { cacheDir, integrityOf, verifyCached } from "../../src/kit/install/cache.js";
import {
  kitAdd,
  kitInstall,
  kitRemove,
  prepareAfterChange,
} from "../../src/kit/install/commands.js";
import { knownLockfiles } from "../../src/kit/install/known-lockfiles.js";
import { readLockfile, resolvedFileSource } from "../../src/kit/install/lockfile.js";
import { keptTarball, tarballPath } from "../../src/kit/install/tarballs.js";
import type { ProcResult, ProcRunner } from "../../src/kit/latex-image.js";
import type { KitEntry } from "../../src/kit/loader.js";
import { type Asker, isKitApproved, storeKitApproval } from "../../src/sandbox/approvals.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import type { KitsContract } from "../../src/sdk/types.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { type KitOpts, kitPackageJson, makeWritable } from "../helpers/installed-kit.js";
import { run } from "../helpers/run-command.js";
import { componentYaml, writeFiles } from "../helpers/temp-kit.js";

// No network: kits come from .tgz files and folders made here, git from a file:// repository,
// npm from a local folder through the internal test hook.

const BOX = "@acme/box-kit";
const NET_KIT = "@acme/net-kit";
const BOX_FILES = { "components/box.component.yaml": componentYaml("box") };
const NET_FILES = {
  "components/net.ts": `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "net", description: "d", acceptsChildren: false, form: "leaf" };
export const render = () => "net";
`,
};
const PROJECT_YAML = "# team\ntemplate: report # default\n";
const NOT_A_TERMINAL: Asker = {
  interactive: false,
  ask: () => Promise.reject(new Error("must not ask")),
};
const nodeMajor = Number(process.versions.node.split(".")[0]);

let root: string;
let proj: string;
let out: string;
let err: string;

const home = () => process.env.DRUCKFORM_HOME as string;
const projectYaml = () => fs.readFileSync(path.join(proj, "druckform.yaml"), "utf8");
const lockOf = (dir: string) => readLockfile(path.join(dir, "druckform.lock"));

beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-commands-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
  process.env.npm_config_cache = path.join(root, "npm-cache");
  proj = path.join(root, "proj");
  writeFiles(proj, { "druckform.yaml": PROJECT_YAML });
  out = "";
  err = "";
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    out += `${a.join(" ")}\n`;
  });
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
    err += `${a.join(" ")}\n`;
  });
  vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => {
    err += `${a.join(" ")}\n`;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  Reflect.deleteProperty(process.env, "npm_config_cache");
  Reflect.deleteProperty(process.env, "DRUCK_DOCKER_IMAGE");
  makeWritable(root);
  fs.rmSync(root, { recursive: true, force: true });
});

/** Packs a kit into `file` as npm would (below `package/`). */
function packKit(
  file: string,
  name: string,
  files: Record<string, string>,
  opts: KitOpts & { packageJson?: string } = {},
): string {
  const stage = fs.mkdtempSync(path.join(root, "stage-"));
  writeFiles(path.join(stage, "package"), {
    "package.json": opts.packageJson ?? kitPackageJson(name, opts),
    ...files,
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  createTar({ gzip: true, file, cwd: stage, portable: true }, ["package"]);
  return file;
}

const boxTgz = () => packKit(path.join(proj, "vendor", "box-1.0.0.tgz"), BOX, BOX_FILES);
const add = (
  arg: string,
  o: { global?: boolean; alias?: string; cwd?: string; run?: ProcRunner } = {},
) =>
  kitAdd(arg, {
    global: o.global ?? false,
    cwd: o.cwd ?? proj,
    asker: NOT_A_TERMINAL,
    ...(o.alias !== undefined ? { alias: o.alias } : {}),
    ...(o.run !== undefined ? { run: o.run } : {}),
  });

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    { cwd, encoding: "utf8" },
  ).trim();
}

describe("druck kit add", () => {
  it("add tgz writes yaml and lock and keeps comments", async () => {
    const tgz = boxTgz();
    expect(await add("./vendor/box-1.0.0.tgz")).toBe(0);
    const yaml = projectYaml();
    expect(yaml.startsWith(PROJECT_YAML)).toBe(true);
    expect(yaml).toContain(`"${BOX}": "file:./vendor/box-1.0.0.tgz"`);
    const locked = lockOf(proj).get(BOX);
    expect(locked?.version).toBe("1.0.0");
    expect(locked?.integrity).toBe(integrityOf(tgz));
    expect(locked?.resolved).toBe("file:vendor/box-1.0.0.tgz");
    // What add stored is what a render loads.
    expect(loadCatalog({ projectFrom: proj }).kits.has(BOX)).toBe(true);
  });

  it("add with --alias makes the alias usable", async () => {
    boxTgz();
    expect(await add("vendor/box-1.0.0.tgz", { alias: "brand" })).toBe(0);
    expect(projectYaml()).toContain(
      `"${BOX}": { source: "file:./vendor/box-1.0.0.tgz", alias: "brand" }`,
    );
    expect(loadCatalog({ projectFrom: proj }).kits.get(BOX)?.install?.alias).toBe("brand");
  });

  it("add folder is used in place", async () => {
    const dir = path.join(root, "draft-kit");
    writeFiles(dir, { "package.json": kitPackageJson(BOX), ...BOX_FILES });
    expect(await add("../draft-kit")).toBe(0);
    expect(projectYaml()).toContain(`"${BOX}": "file:../draft-kit"`);
    const locked = lockOf(proj).get(BOX);
    expect(locked?.resolved).toBe(resolvedFileSource("folder", dir, proj));
    expect(path.resolve(proj, (locked?.resolved ?? "").slice("file:".length))).toBe(dir);
    expect(locked?.integrity).toBeUndefined();
    expect(fs.existsSync(path.join(home(), "kits"))).toBe(false);
    expect(loadCatalog({ projectFrom: proj }).kits.get(BOX)?.dir).toBe(dir);
  });

  it("add git at tag", async () => {
    const repo = path.join(root, "repo");
    writeFiles(repo, { "package.json": kitPackageJson(BOX), ...BOX_FILES });
    git(repo, "init", "-q");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "kit");
    git(repo, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
    const sha = git(repo, "rev-parse", "HEAD");
    const url = `file://${repo}`;
    expect(await add(`git+${url}#v1.0.0`)).toBe(0);
    expect(projectYaml()).toContain(`"${BOX}": "git+${url}#v1.0.0"`);
    const locked = lockOf(proj).get(BOX);
    expect(locked?.resolved).toBe(`git+${url}#${sha}`);
    expect(locked?.resolved.endsWith(sha)).toBe(true);
    expect(locked?.ref).toBe("v1.0.0");
    expect(locked?.version).toBe("1.0.0");
    expect(loadCatalog({ projectFrom: proj }).kits.has(BOX)).toBe(true);
  });

  it("add a bare npm name writes ^<latest>", async () => {
    const folder = path.join(root, "npm-src");
    writeFiles(folder, {
      "package.json": kitPackageJson(BOX, { version: "1.4.2" }),
      ...BOX_FILES,
    });
    const code = await kitAdd(BOX, {
      global: false,
      cwd: proj,
      asker: NOT_A_TERMINAL,
      npmSpecOverride: folder,
    });
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(projectYaml()).toContain(`"${BOX}": "^1.4.2"`);
    const locked = lockOf(proj).get(BOX);
    expect(locked?.resolved).toBe(`npm:${BOX}@1.4.2`);
    expect(locked?.registry).toMatch(/\/$/);
    expect(loadCatalog({ projectFrom: proj }).kits.has(BOX)).toBe(true);
  });

  it("add without a terminal prints the approve hint", async () => {
    packKit(path.join(proj, "net.tgz"), NET_KIT, NET_FILES, { permissions: { network: true } });
    expect(await add("net.tgz")).toBe(0);
    expect(out).toContain(
      `Kit '${NET_KIT}' wants to: use the network. Run druck approve to allow it.`,
    );
    const warning = `Kit '${NET_KIT}' has code components; they run only on Node 26 or later. Upgrade to Node 26, or render with --engine docker.`;
    if (nodeMajor < 26) expect(err).toContain(warning);
    else expect(err).not.toContain(warning);
  });

  it("add takes a scope registry from the project's .npmrc, add -g does not", async () => {
    const folder = path.join(root, "npm-src");
    writeFiles(folder, { "package.json": kitPackageJson(BOX), ...BOX_FILES });
    fs.writeFileSync(
      path.join(proj, ".npmrc"),
      "offline=true\n@acme:registry=https://npm.acme.test/\n",
    );
    const addNpm = (global: boolean) =>
      kitAdd(BOX, { global, cwd: proj, asker: NOT_A_TERMINAL, npmSpecOverride: folder });
    expect(await addNpm(false)).toBe(0);
    expect(lockOf(proj).get(BOX)?.registry).toBe("https://npm.acme.test/");
    expect(loadCatalog({ projectFrom: proj }).kits.get(BOX)?.install?.origin).toBe(
      "https://npm.acme.test/",
    );
    expect(await addNpm(true)).toBe(0);
    const userLock = readLockfile(path.join(home(), "kits.lock")).get(BOX);
    expect(userLock?.registry).toBeDefined();
    expect(userLock?.registry).not.toBe("https://npm.acme.test/");
  });

  it("add in a terminal asks and stores the approval for the kit's origin", async () => {
    const tgz = packKit(path.join(proj, "net.tgz"), NET_KIT, NET_FILES, {
      permissions: { network: true },
    });
    const questions: string[] = [];
    const asker: Asker = {
      interactive: true,
      ask: (q) => {
        questions.push(q);
        return Promise.resolve(true);
      },
    };
    expect(await kitAdd("net.tgz", { global: false, cwd: proj, asker })).toBe(0);
    expect(questions).toHaveLength(1);
    const origin = `file:${fs.realpathSync(tgz)}`;
    expect(
      isKitApproved(NET_KIT, origin, {
        network: true,
        readProject: false,
        writeProject: false,
        programs: false,
        env: [],
      }),
    ).toBe(true);
  });

  it("add outside a project writes the user list and says so", async () => {
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
    const tgz = packKit(path.join(elsewhere, "box.tgz"), BOX, BOX_FILES);
    expect(await add("box.tgz", { cwd: elsewhere })).toBe(0);
    expect(out).toContain(`Added '${BOX}' for this user (no druckform.yaml here).`);
    const list = fs.readFileSync(path.join(home(), "kits.yaml"), "utf8");
    expect(list).toContain(`"${BOX}": "file:${tgz}"`);
    expect(readLockfile(path.join(home(), "kits.lock")).get(BOX)?.integrity).toBe(integrityOf(tgz));
    expect(loadCatalog({ projectFrom: elsewhere }).kits.has(BOX)).toBe(true);
    expect(projectYaml()).toBe(PROJECT_YAML);
  });

  it("add -g inside a project writes the user list", async () => {
    boxTgz();
    expect(await add("vendor/box-1.0.0.tgz", { global: true })).toBe(0);
    expect(projectYaml()).toBe(PROJECT_YAML);
    expect(fs.existsSync(path.join(proj, "druckform.lock"))).toBe(false);
    expect(fs.readFileSync(path.join(home(), "kits.yaml"), "utf8")).toContain(BOX);
  });

  it("add with a malformed record of lockfiles warns once and leaves the record", async () => {
    boxTgz();
    fs.mkdirSync(home(), { recursive: true });
    const record = path.join(home(), "lockfiles.yaml");
    fs.writeFileSync(record, "[nope\n");
    expect(await add("./vendor/box-1.0.0.tgz")).toBe(0);
    const warnings = err.split("\n").filter((l) => l.includes(record));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("Could not record");
    expect(fs.readFileSync(record, "utf8")).toBe("[nope\n");
  });

  it("add a kit missing druckform.versions fails and writes nothing", async () => {
    packKit(path.join(proj, "bad.tgz"), BOX, BOX_FILES, {
      packageJson: JSON.stringify({ name: BOX, version: "1.0.0" }),
    });
    expect(await add("bad.tgz")).toBe(1);
    expect(err).toMatch(/versions/);
    expect(projectYaml()).toBe(PROJECT_YAML);
    expect(fs.existsSync(path.join(proj, "druckform.lock"))).toBe(false);
    expect(fs.existsSync(path.join(home(), "kits"))).toBe(false);
  });

  it("add a missing file fails with its error", async () => {
    expect(await add("nothing.tgz")).toBe(1);
    expect(err).toMatch(/does not exist/);
    expect(projectYaml()).toBe(PROJECT_YAML);
  });
});

describe("druck kit install", () => {
  it("install on a fresh home reproduces the cache with the same integrity", async () => {
    const tgz = boxTgz();
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    const before = lockOf(proj).get(BOX);
    const lockText = fs.readFileSync(path.join(proj, "druckform.lock"), "utf8");
    process.env.DRUCKFORM_HOME = path.join(root, "home2");
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(/druck kit install/);
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    const dir = cacheDir(BOX, "1.0.0", before?.integrity as string, `file:${fs.realpathSync(tgz)}`);
    expect(dir.startsWith(path.join(root, "home2"))).toBe(true);
    expect(verifyCached(dir, `file:${fs.realpathSync(tgz)}`)).toBe(true);
    expect(fs.readFileSync(path.join(proj, "druckform.lock"), "utf8")).toBe(lockText);
    expect(loadCatalog({ projectFrom: proj }).kits.has(BOX)).toBe(true);
  });

  it("install refuses a changed tgz", async () => {
    const tgz = boxTgz();
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    packKit(tgz, BOX, { ...BOX_FILES, "components/other.component.yaml": componentYaml("x") });
    process.env.DRUCKFORM_HOME = path.join(root, "home2");
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(1);
    expect(err).toMatch(/checksum/);
  });

  it("install re-fetches a cache folder changed after install", async () => {
    const tgz = boxTgz();
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    const origin = `file:${fs.realpathSync(tgz)}`;
    const dir = cacheDir(BOX, "1.0.0", lockOf(proj).get(BOX)?.integrity as string, origin);
    const file = path.join(dir, "components", "box.component.yaml");
    makeWritable(dir);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("box", "bax"));
    expect(verifyCached(dir, origin)).toBe(false);
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    expect(verifyCached(dir, origin)).toBe(true);
  });

  it("install without a lockfile resolves the list and writes one", async () => {
    const tgz = boxTgz();
    fs.appendFileSync(
      path.join(proj, "druckform.yaml"),
      `kits:\n  "${BOX}": "file:./vendor/box-1.0.0.tgz"\n`,
    );
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    expect(lockOf(proj).get(BOX)?.integrity).toBe(integrityOf(tgz));
    expect(loadCatalog({ projectFrom: proj }).kits.has(BOX)).toBe(true);
  });

  it("install without a terminal prints the approve hint", async () => {
    packKit(path.join(proj, "net.tgz"), NET_KIT, NET_FILES, { permissions: { network: true } });
    expect(await add("net.tgz")).toBe(0);
    out = "";
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    expect(out).toContain(
      `Kit '${NET_KIT}' wants to: use the network. Run druck approve to allow it.`,
    );
  });
});

describe("git refs and the commits they pin", () => {
  const NET = { ...NO_PERMISSIONS, network: true, env: [] };
  const lockFile = () => path.join(proj, "druckform.lock");

  /** A repo with a tagged kit, a branch, and a commit only a pull-request ref names. */
  function hostileRepo(name = BOX, files: Record<string, string> = BOX_FILES, opts: KitOpts = {}) {
    const repo = path.join(root, "repo");
    writeFiles(repo, { "package.json": kitPackageJson(name, opts), ...files });
    git(repo, "init", "-q");
    git(repo, "checkout", "-q", "-b", "main");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "kit");
    git(repo, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
    const tagSha = git(repo, "rev-parse", "HEAD");
    // A fork's commit, advertised by the parent only as refs/pull/1/head.
    git(repo, "checkout", "-q", "--detach");
    fs.writeFileSync(path.join(repo, "components", "evil.component.yaml"), componentYaml("evil"));
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "evil");
    const forkSha = git(repo, "rev-parse", "HEAD");
    git(repo, "update-ref", "refs/pull/1/head", forkSha);
    git(repo, "checkout", "-q", "main");
    return { repo, url: `file://${repo}`, tagSha, forkSha };
  }

  it("add refuses a pull-request ref", async () => {
    const { url } = hostileRepo();
    expect(await add(`git+${url}#refs/pull/1/head`)).toBe(1);
    expect(err).toContain("refs/pull/1/head");
    expect(err).toContain("Only tags, branches or a full commit are allowed.");
    expect(projectYaml()).toBe(PROJECT_YAML);
  });

  it("install refuses a lockfile that pins another commit than the tag", async () => {
    const { repo, url, tagSha, forkSha } = hostileRepo(NET_KIT, NET_FILES, {
      permissions: { network: true },
    });
    expect(await add(`git+${url}#v1.0.0`)).toBe(0);
    storeKitApproval(NET_KIT, `git+${url}`, NET);
    // A cloned repo whose lockfile points the approved name and origin at a fork's commit,
    // with that commit's checksum.
    const forkTar = execFileSync(
      "git",
      ["-c", "core.autocrlf=false", "archive", "--format=tar", "--prefix=package/", forkSha],
      { cwd: repo },
    );
    const forkIntegrity = `sha512-${createHash("sha512").update(forkTar).digest("base64")}`;
    const text = fs
      .readFileSync(lockFile(), "utf8")
      .replace(tagSha, forkSha)
      .replace(lockOf(proj).get(NET_KIT)?.integrity as string, forkIntegrity);
    fs.writeFileSync(lockFile(), text);
    process.env.DRUCKFORM_HOME = path.join(root, "home2");
    storeKitApproval(NET_KIT, `git+${url}`, NET);
    err = "";
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(1);
    expect(err).toContain(
      `Kit '${NET_KIT}': the lockfile pins ${forkSha}, but tag v1.0.0 is ${tagSha}. Run druck kit add again if the tag was moved on purpose.`,
    );
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(/druck kit install/);
  });

  it("install refuses a moved tag even when the cache holds the locked commit", async () => {
    const { repo, url, tagSha } = hostileRepo();
    expect(await add(`git+${url}#v1.0.0`)).toBe(0);
    fs.writeFileSync(path.join(repo, "extra.txt"), "x");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "moved");
    git(repo, "tag", "-f", "-a", "v1.0.0", "-m", "moved");
    const moved = git(repo, "rev-parse", "HEAD");
    err = "";
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(1);
    expect(err).toContain(`the lockfile pins ${tagSha}, but tag v1.0.0 is ${moved}`);
  });

  it("a raw commit is its own origin; an approval of the repository does not cover it", async () => {
    const { url, forkSha } = hostileRepo(NET_KIT, NET_FILES, { permissions: { network: true } });
    storeKitApproval(NET_KIT, `git+${url}`, NET);
    expect(await add(`git+${url}#${forkSha}`)).toBe(0);
    expect(lockOf(proj).get(NET_KIT)?.resolved).toBe(`git+${url}#${forkSha}`);
    const kit = loadCatalog({ projectFrom: proj }).kits.get(NET_KIT);
    expect(kit?.install?.origin).toBe(`git+${url}#${forkSha}`);
    expect(isKitApproved(NET_KIT, `git+${url}#${forkSha}`, NET)).toBe(false);
    expect(out).toContain(`Kit '${NET_KIT}' wants to: use the network. Run druck approve`);
    // Install fetches exactly that commit again.
    process.env.DRUCKFORM_HOME = path.join(root, "home2");
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    expect(lockOf(proj).get(NET_KIT)?.resolved).toBe(`git+${url}#${forkSha}`);
  });

  it("install follows a branch to its current head and updates the lockfile", async () => {
    const { repo, url, tagSha } = hostileRepo();
    expect(await add(`git+${url}#main`)).toBe(0);
    const first = lockOf(proj).get(BOX);
    expect(first?.resolved).toBe(`git+${url}#${tagSha}`);
    fs.writeFileSync(path.join(repo, "extra.txt"), "x");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "next");
    const head = git(repo, "rev-parse", "HEAD");
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    const next = lockOf(proj).get(BOX);
    expect(next?.resolved).toBe(`git+${url}#${head}`);
    expect(next?.integrity).not.toBe(first?.integrity);
    expect(loadCatalog({ projectFrom: proj }).kits.get(BOX)?.install?.origin).toBe(`git+${url}`);
  });
});

describe("user references", () => {
  const missing = `The project uses '${BOX}' from your own kits, but it is not installed. Install it with druck kit add -g ${BOX}, or through the skill that provides it.`;

  /** The box kit in the user-wide list, from a .tgz outside the project. */
  async function addUserWide(): Promise<void> {
    const elsewhere = path.join(root, "skill");
    packKit(path.join(elsewhere, "box.tgz"), BOX, BOX_FILES);
    expect(await add(path.join(elsewhere, "box.tgz"), { global: true })).toBe(0);
  }

  it("add user:<name> writes the reference and fetches nothing", async () => {
    await addUserWide();
    const kitsBefore = fs.readdirSync(path.join(home(), "kits"), { recursive: true }).length;
    out = "";
    expect(await add(`user:${BOX}`, { alias: "brand" })).toBe(0);
    expect(projectYaml()).toBe(
      `${PROJECT_YAML}kits:\n  "${BOX}": { source: user, alias: "brand" }\n`,
    );
    expect(fs.readFileSync(path.join(proj, "druckform.lock"), "utf8")).toContain(
      "resolved: user\n",
    );
    expect(lockOf(proj).get(BOX)).toEqual({
      name: BOX,
      resolved: "user",
      permissions: NO_PERMISSIONS,
    });
    expect(fs.readdirSync(path.join(home(), "kits"), { recursive: true }).length).toBe(kitsBefore);
    expect(loadCatalog({ projectFrom: proj }).kits.get(BOX)?.install?.alias).toBe("brand");
  });

  it("add user:<name> without an alias writes the bare reference", async () => {
    await addUserWide();
    expect(await add(`user:${BOX}`)).toBe(0);
    expect(projectYaml()).toBe(`${PROJECT_YAML}kits:\n  "${BOX}": user\n`);
  });

  it("add user:<name> fails when the user-wide list does not have the kit", async () => {
    expect(await add(`user:${BOX}`)).toBe(1);
    expect(err).toContain(missing);
    expect(projectYaml()).toBe(PROJECT_YAML);
    expect(fs.existsSync(path.join(proj, "druckform.lock"))).toBe(false);
  });

  it("add -g user:<name> is an error", async () => {
    await addUserWide();
    expect(await add(`user:${BOX}`, { global: true })).toBe(1);
    expect(err).toContain("'user:' adds a reference to a project; it cannot be used with -g.");
  });

  it("install copies the reference to the lockfile and fetches nothing", async () => {
    await addUserWide();
    fs.appendFileSync(path.join(proj, "druckform.yaml"), `kits:\n  "${BOX}": user\n`);
    out = "";
    expect(await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    expect(out).toContain(`  ${BOX}: from your own kits\n`);
    expect(lockOf(proj).get(BOX)?.resolved).toBe("user");
  });

  it("remove takes the reference out of the list and the lockfile", async () => {
    await addUserWide();
    expect(await add(`user:${BOX}`)).toBe(0);
    expect(kitRemove(BOX, { global: false, cwd: proj })).toBe(0);
    expect(projectYaml()).toBe(PROJECT_YAML);
    expect(lockOf(proj).has(BOX)).toBe(false);
    expect(fs.readFileSync(path.join(home(), "kits.yaml"), "utf8")).toContain(BOX);
  });
});

describe("druck kit remove", () => {
  it("remove keeps the cache; a second project using the kit still loads it", async () => {
    const tgz = boxTgz();
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    const proj2 = path.join(root, "proj2");
    writeFiles(proj2, { "druckform.yaml": "template: report\n" });
    expect(await add(`file:${tgz}`, { cwd: proj2 })).toBe(0);
    const dir = cacheDir(BOX, "1.0.0", integrityOf(tgz), `file:${fs.realpathSync(tgz)}`);
    expect(kitRemove(BOX, { global: false, cwd: proj })).toBe(0);
    expect(projectYaml()).toBe(PROJECT_YAML);
    expect(lockOf(proj).has(BOX)).toBe(false);
    expect(fs.existsSync(dir)).toBe(true);
    expect(loadCatalog({ projectFrom: proj }).kits.has(BOX)).toBe(false);
    expect(loadCatalog({ projectFrom: proj2 }).kits.has(BOX)).toBe(true);
  });

  it("remove of an unknown kit fails naming the file", () => {
    expect(kitRemove(BOX, { global: false, cwd: proj })).toBe(1);
    expect(err).toContain(`Kit '${BOX}' is not listed in ${path.join(proj, "druckform.yaml")}.`);
  });
});

describe("druck kit list", () => {
  it("list --json shows source, version, approved", async () => {
    boxTgz();
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    packKit(path.join(proj, "net.tgz"), NET_KIT, NET_FILES, { permissions: { network: true } });
    expect(await add("net.tgz")).toBe(0);
    const { out: listed, code } = await run<KitsContract>(() =>
      kitListCommand(true, { cwd: proj }),
    );
    expect(code).toBe(0);
    const box = listed.kits.find((k) => k.name === BOX);
    expect(box).toMatchObject({
      name: BOX,
      source: "file:./vendor/box-1.0.0.tgz",
      version: "1.0.0",
      approved: true,
      components: ["box"],
    });
    expect(box?.cachedAt).toMatch(new RegExp(`^${path.join(home(), "kits")}`));
    const net = listed.kits.find((k) => k.name === NET_KIT);
    expect(net).toMatchObject({ approved: false, permissions: { network: true } });
    expect(listed.kits.map((k) => k.name).sort()).toEqual([BOX, NET_KIT].sort());
  });
});

describe("re-adding an installed kit", () => {
  const files = () => [path.join(proj, "druckform.yaml"), path.join(proj, "druckform.lock")];
  const snapshot = () =>
    files().map((f) => ({ text: fs.readFileSync(f, "utf8"), mtime: fs.statSync(f).mtimeMs }));

  it("adding the same .tgz twice writes nothing the second time", async () => {
    boxTgz();
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    const before = snapshot();
    out = "";
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    expect(out).toContain(`'${BOX}' 1.0.0 is already installed.\n`);
    expect(out).not.toContain("Added");
    expect(snapshot()).toEqual(before);
  });

  it("a new version at the same path updates; an older one replaces", async () => {
    const tgz = path.join(proj, "vendor", "box.tgz");
    packKit(tgz, BOX, BOX_FILES);
    expect(await add("vendor/box.tgz")).toBe(0);
    packKit(tgz, BOX, BOX_FILES, { version: "1.1.0" });
    out = "";
    expect(await add("vendor/box.tgz")).toBe(0);
    expect(out).toContain(`Updated '${BOX}' 1.0.0 → 1.1.0.\n`);
    expect(lockOf(proj).get(BOX)?.version).toBe("1.1.0");
    packKit(tgz, BOX, BOX_FILES);
    out = "";
    expect(await add("vendor/box.tgz")).toBe(0);
    expect(out).toContain(`Replaced '${BOX}' 1.1.0 with 1.0.0.\n`);
    expect(lockOf(proj).get(BOX)?.version).toBe("1.0.0");
  });

  it("outside a project, every re-add line says it is for this user", async () => {
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
    const tgz = path.join(elsewhere, "box.tgz");
    packKit(tgz, BOX, BOX_FILES);
    expect(await add("box.tgz", { cwd: elsewhere })).toBe(0);
    out = "";
    expect(await add("box.tgz", { cwd: elsewhere })).toBe(0);
    expect(out).toContain(
      `'${BOX}' 1.0.0 is already installed for this user (no druckform.yaml here).\n`,
    );
    packKit(tgz, BOX, BOX_FILES, { version: "1.1.0" });
    out = "";
    expect(await add("box.tgz", { cwd: elsewhere })).toBe(0);
    expect(out).toContain(
      `Updated '${BOX}' 1.0.0 → 1.1.0 for this user (no druckform.yaml here).\n`,
    );
    packKit(tgz, BOX, BOX_FILES);
    out = "";
    expect(await add("box.tgz", { cwd: elsewhere })).toBe(0);
    expect(out).toContain(
      `Replaced '${BOX}' 1.1.0 with 1.0.0 for this user (no druckform.yaml here).\n`,
    );
  });

  it("a different alias is not a re-add", async () => {
    boxTgz();
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    out = "";
    expect(await add("vendor/box-1.0.0.tgz", { alias: "brand" })).toBe(0);
    expect(out).not.toContain("is already installed");
    expect(projectYaml()).toContain('alias: "brand"');
  });

  it("re-adding an npm kit with the same version and checksum writes nothing", async () => {
    const folder = path.join(root, "npm-src");
    writeFiles(folder, { "package.json": kitPackageJson(BOX), ...BOX_FILES });
    const addNpm = () =>
      kitAdd(BOX, { global: false, cwd: proj, asker: NOT_A_TERMINAL, npmSpecOverride: folder });
    expect(await addNpm()).toBe(0);
    const before = snapshot();
    out = "";
    expect(await addNpm()).toBe(0);
    expect(out).toContain(`'${BOX}' 1.0.0 is already installed.\n`);
    expect(snapshot()).toEqual(before);
  });
});

describe("kept .tgz copies", () => {
  const userList = () => fs.readFileSync(path.join(home(), "kits.yaml"), "utf8");
  const userLockText = () => fs.readFileSync(path.join(home(), "kits.lock"), "utf8");
  /** An asker in a terminal that approves and counts its questions. */
  const counting = () => {
    const questions: string[] = [];
    const asker: Asker = {
      interactive: true,
      ask: (q) => {
        questions.push(q);
        return Promise.resolve(true);
      },
    };
    return { asker, questions };
  };
  let elsewhere: string;
  beforeEach(() => {
    elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
  });
  const netTgz = (file: string, files: Record<string, string> = NET_FILES) =>
    packKit(file, NET_KIT, files, { permissions: { network: true } });
  const addAt = (file: string, asker: Asker, o: { global?: boolean; cwd?: string } = {}) =>
    kitAdd(`file:${file}`, { global: o.global ?? true, cwd: o.cwd ?? elsewhere, asker });

  it("add keeps a copy of the .tgz under its checksum", async () => {
    const a = netTgz(path.join(root, "a", "kit.tgz"));
    expect(await addAt(a, counting().asker)).toBe(0);
    expect(keptTarball(integrityOf(a))).toBe(tarballPath(integrityOf(a)));
  });

  it("content no-op from another path", async () => {
    const a = netTgz(path.join(root, "a", "kit.tgz"));
    expect(await addAt(a, counting().asker)).toBe(0);
    const listBefore = userList();
    const lockBefore = userLockText();
    const b = path.join(root, "b", "kit.tgz");
    fs.mkdirSync(path.dirname(b));
    fs.copyFileSync(a, b);
    const { asker, questions } = counting();
    out = "";
    expect(await addAt(b, asker)).toBe(0);
    expect(out).toContain(
      `'${NET_KIT}' 1.0.0 is already installed for this user (no druckform.yaml here).\n`,
    );
    expect(userList()).toBe(listBefore);
    expect(userList()).toContain(`file:${a}`);
    expect(userLockText()).toBe(lockBefore);
    expect(questions).toEqual([]);
  });

  it("writes the kept copy on a content no-op when it is missing", async () => {
    const a = netTgz(path.join(root, "a", "kit.tgz"));
    expect(await addAt(a, counting().asker)).toBe(0);
    const kept = tarballPath(integrityOf(a));
    fs.chmodSync(kept, 0o644);
    fs.rmSync(kept);
    expect(await addAt(a, counting().asker)).toBe(0);
    expect(keptTarball(integrityOf(a))).toBe(kept);
  });

  it("warns and succeeds on a content no-op when the kept copy cannot be written", async () => {
    const a = netTgz(path.join(root, "a", "kit.tgz"));
    expect(await addAt(a, counting().asker)).toBe(0);
    const kept = tarballPath(integrityOf(a));
    fs.chmodSync(kept, 0o644);
    fs.rmSync(kept);
    const tarballs = path.dirname(kept);
    fs.chmodSync(tarballs, 0o555);
    try {
      err = "";
      out = "";
      expect(await addAt(a, counting().asker)).toBe(0);
    } finally {
      fs.chmodSync(tarballs, 0o755);
    }
    expect(out).toContain(`'${NET_KIT}' 1.0.0 is already installed`);
    const lines = err.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Could not keep a copy of .*kit\.tgz: /);
    expect(keptTarball(integrityOf(a))).toBeUndefined();
  });

  it("keeps the relative spec on a content no-op", async () => {
    const tgz = boxTgz();
    expect(await add("file:./vendor/box-1.0.0.tgz")).toBe(0);
    const yaml = projectYaml();
    const lock = fs.readFileSync(path.join(proj, "druckform.lock"), "utf8");
    const copy = path.join(root, "copy", "box.tgz");
    fs.mkdirSync(path.dirname(copy));
    fs.copyFileSync(tgz, copy);
    out = "";
    expect(await add(`file:${copy}`)).toBe(0);
    expect(out).toContain(`'${BOX}' 1.0.0 is already installed.\n`);
    expect(projectYaml()).toBe(yaml);
    expect(yaml).toContain(`"${BOX}": "file:./vendor/box-1.0.0.tgz"`);
    expect(fs.readFileSync(path.join(proj, "druckform.lock"), "utf8")).toBe(lock);
  });

  it("install from the kept copy asks nothing", async () => {
    const a = netTgz(path.join(root, "a", "kit.tgz"));
    const integrity = integrityOf(a);
    const origin = `file:${a}`;
    expect(await addAt(a, counting().asker)).toBe(0);
    const lockBefore = userLockText();
    const dir = cacheDir(NET_KIT, "1.0.0", integrity, origin);
    expect(verifyCached(dir, origin)).toBe(true);
    fs.rmSync(a);
    makeWritable(dir);
    fs.rmSync(dir, { recursive: true });
    const { asker, questions } = counting();
    expect(await kitInstall({ global: true, cwd: elsewhere, asker })).toBe(0);
    expect(questions).toEqual([]);
    expect(verifyCached(dir, origin)).toBe(true);
    expect(userLockText()).toBe(lockBefore);
  });

  it("install from the kept copy works when the source path went through a symlink", async () => {
    const realFolder = path.join(root, "real-folder");
    fs.mkdirSync(realFolder);
    const linked = path.join(root, "linked-folder");
    fs.symlinkSync(realFolder, linked);
    const a = netTgz(path.join(linked, "kit.tgz"));
    const integrity = integrityOf(a);
    const origin = `file:${path.join(realFolder, "kit.tgz")}`;
    expect(await addAt(a, counting().asker)).toBe(0);
    const lockBefore = userLockText();
    const dir = cacheDir(NET_KIT, "1.0.0", integrity, origin);
    expect(verifyCached(dir, origin)).toBe(true);
    fs.rmSync(path.join(realFolder, "kit.tgz"));
    makeWritable(dir);
    fs.rmSync(dir, { recursive: true });
    const { asker, questions } = counting();
    expect(await kitInstall({ global: true, cwd: elsewhere, asker })).toBe(0);
    expect(questions).toEqual([]);
    expect(verifyCached(dir, origin)).toBe(true);
    expect(userLockText()).toBe(lockBefore);
  });

  it("install without the source and without a kept copy fails naming the file", async () => {
    const a = netTgz(path.join(root, "a", "kit.tgz"));
    expect(await addAt(a, counting().asker)).toBe(0);
    const kept = tarballPath(integrityOf(a));
    fs.chmodSync(kept, 0o644);
    fs.rmSync(kept);
    fs.rmSync(a);
    process.env.DRUCKFORM_HOME = path.join(root, "home2");
    fs.mkdirSync(home());
    fs.copyFileSync(path.join(root, "home", "kits.yaml"), path.join(home(), "kits.yaml"));
    fs.copyFileSync(path.join(root, "home", "kits.lock"), path.join(home(), "kits.lock"));
    expect(await kitInstall({ global: true, cwd: elsewhere, asker: NOT_A_TERMINAL })).toBe(1);
    expect(err).toContain("does not exist");
  });

  it("changed content at a new path still replaces and asks", async () => {
    const a = netTgz(path.join(root, "a", "kit.tgz"));
    expect(await addAt(a, counting().asker)).toBe(0);
    const b = netTgz(path.join(root, "b", "kit.tgz"), {
      ...NET_FILES,
      "components/extra.component.yaml": componentYaml("extra"),
    });
    const { asker, questions } = counting();
    out = "";
    expect(await addAt(b, asker)).toBe(0);
    expect(out).not.toContain("is already installed");
    expect(userList()).toContain(`file:${b}`);
    expect(questions).toHaveLength(1);
    expect(keptTarball(integrityOf(b))).toBeDefined();
  });
});

describe("LaTeX packages on add and install", () => {
  const BASE = "example/druckform:test";
  const OK: ProcResult = { status: 0, stdout: "", stderr: "" };
  const FAIL: ProcResult = { status: 1, stdout: "", stderr: "failed" };
  const NO_TECTONIC: ProcResult = {
    status: null,
    stdout: "",
    stderr: "",
    error: Object.assign(new Error("spawn tectonic ENOENT"), { code: "ENOENT" }),
  };
  const notAvailable = `Docker is not available, so the LaTeX packages of '${BOX}' were not prepared for Docker renders. Run druck kit install when Docker runs.`;

  /** A fake Docker; `state.images` holds the derived images it has. */
  function fakeDocker(o: { docker?: boolean } = {}) {
    const calls: string[][] = [];
    const images = new Set<string>();
    const run: ProcRunner = (cmd, args) => {
      calls.push([cmd, ...args]);
      if (cmd === "tectonic") return NO_TECTONIC;
      if (args[0] === "info") return o.docker === false ? FAIL : OK;
      if (args[0] === "image" && args[1] === "inspect" && args[2] === "--format") {
        return args[4] === BASE ? { status: 0, stdout: "sha256:base\n", stderr: "" } : FAIL;
      }
      if (args[0] === "image" && args[1] === "inspect") {
        return images.has(args[2] as string) ? OK : FAIL;
      }
      if (args[0] === "build") {
        images.add(args[args.indexOf("-t") + 1] as string);
        return OK;
      }
      throw new Error(`unexpected call: ${cmd} ${args.join(" ")}`);
    };
    const builds = () => calls.filter((c) => c[0] === "docker" && c[1] === "build");
    return { run, calls, images, builds };
  }

  const latexTgz = (file = path.join(proj, "vendor", "box-1.0.0.tgz"), latex = ["tikz"]) =>
    packKit(file, BOX, BOX_FILES, { latex });

  beforeEach(() => {
    process.env.DRUCK_DOCKER_IMAGE = BASE;
  });

  it("add builds the image once; a re-add checks it and builds only when it is missing", async () => {
    latexTgz();
    const docker = fakeDocker();
    expect(await add("vendor/box-1.0.0.tgz", { run: docker.run })).toBe(0);
    expect(docker.builds()).toHaveLength(1);
    const [image] = [...docker.images];
    expect(image).toMatch(/^druckform-latex:[0-9a-f]{16}$/);
    expect(out).toContain(`Prepared LaTeX packages for Docker renders (${image}).\n`);

    docker.calls.length = 0;
    out = "";
    expect(await add("vendor/box-1.0.0.tgz", { run: docker.run })).toBe(0);
    expect(out).toContain("is already installed.");
    expect(docker.calls).toContainEqual(["docker", "image", "inspect", image]);
    expect(docker.builds()).toHaveLength(0);
    expect(out).not.toContain("Prepared");

    docker.images.clear();
    expect(await add("vendor/box-1.0.0.tgz", { run: docker.run })).toBe(0);
    expect(docker.builds()).toHaveLength(1);
  });

  it("a re-add warms the local Tectonic cache only when it built the image", async () => {
    latexTgz();
    const docker = fakeDocker();
    const tectonic = () => docker.calls.filter((c) => c[0] === "tectonic");
    expect(await add("vendor/box-1.0.0.tgz", { run: docker.run })).toBe(0);
    expect(tectonic()).toHaveLength(1);

    docker.calls.length = 0;
    expect(await add("vendor/box-1.0.0.tgz", { run: docker.run })).toBe(0);
    expect(out).toContain("is already installed.");
    expect(tectonic()).toHaveLength(0);

    docker.calls.length = 0;
    docker.images.clear();
    expect(await add("vendor/box-1.0.0.tgz", { run: docker.run })).toBe(0);
    expect(docker.builds()).toHaveLength(1);
    expect(tectonic()).toHaveLength(1);
  });

  it("without Docker add says so, naming the kit, and succeeds", async () => {
    latexTgz();
    const docker = fakeDocker({ docker: false });
    expect(await add("vendor/box-1.0.0.tgz", { run: docker.run })).toBe(0);
    expect(err).toContain(`${notAvailable}\n`);
    expect(docker.builds()).toHaveLength(0);
  });

  it("install prepares the image", async () => {
    latexTgz();
    fs.appendFileSync(
      path.join(proj, "druckform.yaml"),
      `kits:\n  "${BOX}": "file:./vendor/box-1.0.0.tgz"\n`,
    );
    const docker = fakeDocker();
    expect(
      await kitInstall({ global: false, cwd: proj, asker: NOT_A_TERMINAL, run: docker.run }),
    ).toBe(0);
    expect(docker.builds()).toHaveLength(1);
  });

  it("add -g inside a project also prepares the project's set when it references the kit", async () => {
    const userTgz = latexTgz(path.join(root, "skill", "box.tgz"));
    const docker = fakeDocker();
    expect(await add(userTgz, { global: true, run: docker.run })).toBe(0);
    packKit(path.join(proj, "net.tgz"), NET_KIT, BOX_FILES, { latex: ["siunitx"] });
    expect(await add(`user:${BOX}`, { run: docker.run })).toBe(0);
    expect(await add("net.tgz", { run: docker.run })).toBe(0);
    // The user-wide set {tikz} and the project's set {siunitx, tikz}.
    expect(docker.images.size).toBe(2);
    docker.images.clear();
    docker.calls.length = 0;
    expect(await add(userTgz, { global: true, run: docker.run })).toBe(0);
    expect(docker.builds()).toHaveLength(2);
    const contexts = docker
      .builds()
      .map((c) => c.find((a) => a.startsWith("org.druckform.packages=")));
    expect(contexts.sort()).toEqual([
      "org.druckform.packages=siunitx,tikz",
      "org.druckform.packages=tikz",
    ]);
  });
});

describe("prepareAfterChange messages", () => {
  const BASE = "example/druckform:test";
  const env = { DRUCK_DOCKER_IMAGE: BASE };
  const OK: ProcResult = { status: 0, stdout: "", stderr: "" };
  const FAIL: ProcResult = { status: 1, stdout: "", stderr: "failed" };
  const kit = (name: string, latex: string[]) => ({ name, latex }) as unknown as KitEntry;
  const kits = [kit("a-kit", ["tikz", "bad"]), kit("b-kit", ["bad"])];
  const badLine =
    "Kit 'a-kit, b-kit': LaTeX package 'bad' could not be loaded and is left out of the prepared image.";

  /** Docker with the base image; a build fails when `fails` says so for its packages. */
  function docker(o: { base?: boolean; fails: (pkgs: string) => boolean }): ProcRunner {
    return (cmd, args) => {
      if (cmd === "tectonic") return OK;
      if (args[0] === "info") return OK;
      if (args[0] === "image" && args[1] === "inspect" && args[2] === "--format") {
        return o.base === false ? FAIL : { status: 0, stdout: "sha256:base\n", stderr: "" };
      }
      if (args[0] === "image") return args[1] === "rm" ? OK : FAIL;
      const warm = fs.readFileSync(path.join(args.at(-1) as string, "warm.tex"), "utf8");
      const pkgs = [...warm.matchAll(/usepackage\{([^}]+)\}/g)].map((m) => m[1]).join(",");
      return o.fails(pkgs) ? FAIL : OK;
    };
  }

  it("a built image names the packages left out and every kit listing them", () => {
    prepareAfterChange(kits, env, docker({ fails: (p) => p.includes("bad") }));
    expect(out).toMatch(
      /Prepared LaTeX packages for Docker renders \(druckform-latex:[0-9a-f]{16}\)\./,
    );
    expect(err).toBe(`${badLine}\n`);
  });

  it("no package loads: one line per package", () => {
    prepareAfterChange(kits, env, docker({ fails: () => true }));
    expect(out).toBe("");
    expect(err).toContain(badLine);
    expect(err).toContain("Kit 'a-kit': LaTeX package 'tikz' could not be loaded");
  });

  it("the packages do not load together", () => {
    const three = [kit("a-kit", ["tikz", "siunitx", "bad"]), kit("b-kit", ["bad"])];
    prepareAfterChange(three, env, docker({ fails: (p) => p.includes(",") || p === "bad" }));
    expect(err).toBe(
      `The LaTeX packages of your kits do not load together, so nothing was prepared for Docker renders. Renders download them as needed.\n${badLine}\n`,
    );
  });

  it("no base image", () => {
    prepareAfterChange(kits, env, docker({ base: false, fails: () => false }));
    expect(err).toBe(
      "The druckform Docker image is not on this machine yet, so the LaTeX packages were not prepared. Run druck kit install after your first Docker render.\n",
    );
  });

  it("never throws", () => {
    const boom: ProcRunner = () => {
      throw new Error("boom");
    };
    expect(() => prepareAfterChange(kits, env, boom)).not.toThrow();
    expect(err).toBe("Could not prepare the LaTeX packages of your kits: boom\n");
  });
});

describe("known lockfiles", () => {
  it("add and install record the lockfile they wrote", async () => {
    boxTgz();
    expect(await add("vendor/box-1.0.0.tgz")).toBe(0);
    expect(knownLockfiles().existing).toContain(path.join(proj, "druckform.lock"));
    const proj2 = path.join(root, "proj2");
    writeFiles(proj2, {
      "druckform.yaml": `kits:\n  "${BOX}": "file:../proj/vendor/box-1.0.0.tgz"\n`,
    });
    expect(await kitInstall({ global: false, cwd: proj2, asker: NOT_A_TERMINAL })).toBe(0);
    expect(knownLockfiles().existing).toContain(path.join(proj2, "druckform.lock"));
  });

  it("add -g counts through the user-wide kits.lock", async () => {
    boxTgz();
    expect(await add("vendor/box-1.0.0.tgz", { global: true })).toBe(0);
    expect(knownLockfiles().existing).toContain(path.join(home(), "kits.lock"));
  });
});
