import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { c as createTar } from "tar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitListCommand } from "../../src/commands/kit-list.js";
import { cacheDir, integrityOf, verifyCached } from "../../src/kit/install/cache.js";
import { kitAdd, kitInstall, kitRemove } from "../../src/kit/install/commands.js";
import { readLockfile, resolvedFileSource } from "../../src/kit/install/lockfile.js";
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
  createTar({ gzip: true, file, cwd: stage, sync: true, portable: true }, ["package"]);
  return file;
}

const boxTgz = () => packKit(path.join(proj, "vendor", "box-1.0.0.tgz"), BOX, BOX_FILES);
const add = (arg: string, o: { global?: boolean; alias?: string; cwd?: string } = {}) =>
  kitAdd(arg, {
    global: o.global ?? false,
    cwd: o.cwd ?? proj,
    asker: NOT_A_TERMINAL,
    ...(o.alias !== undefined ? { alias: o.alias } : {}),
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
    const warning = `Kit '${NET_KIT}' has code components; they run only on Node 26 or later.`;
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
    const bundled = listed.kits.find((k) => k.name === "@druckform/consulting-kit");
    expect(bundled).toMatchObject({ source: "bundled", cachedAt: null, approved: true });
  });
});
