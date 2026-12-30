import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitAdd } from "../../src/kit/install/commands.js";
import { installedKitsOf } from "../../src/kit/install/installed.js";
import { readLockfile } from "../../src/kit/install/lockfile.js";
import { kitUpdate } from "../../src/kit/install/update.js";
import { loadProject } from "../../src/project/project.js";
import { type Asker, kitsNeedingApproval } from "../../src/sandbox/approvals.js";
import { kitPackageJson, makeWritable } from "../helpers/installed-kit.js";
import { componentYaml, writeFiles } from "../helpers/temp-kit.js";

// No network: npm packs local folders through the test hooks, git reads file:// repositories.

const BOX = "@acme/box-kit";
const OTHER = "@acme/other-kit";
const BOX_FILES = { "components/box.component.yaml": componentYaml("box") };
const NET_FILES = {
  "components/net.ts": `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "net", description: "d", acceptsChildren: false, form: "leaf" };
export const render = () => "net";
`,
};
const NOT_A_TERMINAL: Asker = {
  interactive: false,
  ask: () => Promise.reject(new Error("must not ask")),
};

let root: string;
let proj: string;
let out: string;
let err: string;

const lockPath = () => path.join(proj, "druckform.lock");
const lockText = () => fs.readFileSync(lockPath(), "utf8");
const locked = (name: string) => readLockfile(lockPath()).get(name);

beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-update-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
  process.env.npm_config_cache = path.join(root, "npm-cache");
  proj = path.join(root, "proj");
  writeFiles(proj, { "druckform.yaml": "template: report\n" });
  out = "";
  err = "";
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    out += `${a.join(" ")}\n`;
  });
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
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

/** A folder npm packs as `name`@`version`. */
function npmFolder(
  name: string,
  version: string,
  files: Record<string, string> = BOX_FILES,
  permissions?: Record<string, unknown>,
): string {
  const dir = path.join(root, "npm", `${name.replace(/[@/]/g, "_")}-${version}`);
  writeFiles(dir, {
    "package.json": kitPackageJson(name, { version, ...(permissions ? { permissions } : {}) }),
    ...files,
  });
  return dir;
}

/** What `npm view <name> versions dist-tags --json` prints for these versions. */
function npmView(versions: string[]): string {
  return JSON.stringify({ versions, "dist-tags": { latest: versions[versions.length - 1] } });
}

async function addNpm(name: string, folder: string, global = false): Promise<void> {
  const code = await kitAdd(name, {
    global,
    cwd: proj,
    asker: NOT_A_TERMINAL,
    npmSpecOverride: folder,
  });
  expect(code).toBe(0);
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    { cwd, encoding: "utf8" },
  ).trim();
}

/** A git repository holding the box kit on branch main, tagged v1.0.0. */
function makeRepo(): { repo: string; url: string } {
  const repo = path.join(root, "repo");
  writeFiles(repo, { "package.json": kitPackageJson(BOX), ...BOX_FILES });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "kit");
  git(repo, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
  return { repo, url: `file://${repo}` };
}

describe("druck kit update", () => {
  it("moves an npm kit to the newest version in its range, never a new major", async () => {
    await addNpm(BOX, npmFolder(BOX, "1.0.0"));
    expect(locked(BOX)?.version).toBe("1.0.0");
    out = "";
    const code = await kitUpdate({
      global: false,
      cwd: proj,
      asker: NOT_A_TERMINAL,
      npmViewOverride: { [BOX]: npmView(["1.0.0", "1.2.0", "2.0.0"]) },
      npmSpecOverride: { [BOX]: npmFolder(BOX, "1.2.0") },
    });
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out).toContain(`Updated '${BOX}' 1.0.0 → 1.2.0.\n`);
    expect(out).not.toContain("2.0.0");
    expect(locked(BOX)?.version).toBe("1.2.0");
    expect(locked(BOX)?.resolved).toBe(`npm:${BOX}@1.2.0`);
    expect(fs.readFileSync(path.join(proj, "druckform.yaml"), "utf8")).toContain(
      `"${BOX}": "^1.0.0"`,
    );
  });

  it("moves a git branch to its new head", async () => {
    const { repo, url } = makeRepo();
    const first = git(repo, "rev-parse", "HEAD");
    expect(
      await kitAdd(`git+${url}#main`, { global: false, cwd: proj, asker: NOT_A_TERMINAL }),
    ).toBe(0);
    git(repo, "commit", "-q", "--allow-empty", "-m", "later");
    const head = git(repo, "rev-parse", "HEAD");
    out = "";
    expect(await kitUpdate({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    expect(locked(BOX)?.resolved).toBe(`git+${url}#${head}`);
    expect(out).toContain(`Updated '${BOX}' ${first.slice(0, 7)} → ${head.slice(0, 7)}.\n`);
  });

  it("leaves a git tag where it is and says how to move it", async () => {
    const { repo, url } = makeRepo();
    expect(
      await kitAdd(`git+${url}#v1.0.0`, { global: false, cwd: proj, asker: NOT_A_TERMINAL }),
    ).toBe(0);
    git(repo, "commit", "-q", "--allow-empty", "-m", "later");
    git(repo, "tag", "v1.1.0");
    const before = lockText();
    out = "";
    expect(await kitUpdate({ global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    expect(out).toContain(
      `Kit '${BOX}' stays at v1.0.0. To move it, run druck kit add git+${url}#v1.1.0.\n`,
    );
    expect(out).toContain("All kits are up to date.\n");
    expect(lockText()).toBe(before);
  });

  it("says all kits are up to date when nothing moves, and writes nothing", async () => {
    await addNpm(BOX, npmFolder(BOX, "1.0.0"));
    const before = lockText();
    out = "";
    const code = await kitUpdate({
      global: false,
      cwd: proj,
      asker: NOT_A_TERMINAL,
      npmViewOverride: { [BOX]: npmView(["1.0.0", "2.0.0"]) },
    });
    expect(code).toBe(0);
    expect(out).toBe("All kits are up to date.\n");
    expect(lockText()).toBe(before);
  });

  it("writes nothing when one kit fails, and names it", async () => {
    await addNpm(BOX, npmFolder(BOX, "1.0.0"));
    await addNpm(OTHER, npmFolder(OTHER, "1.0.0"));
    const before = lockText();
    out = "";
    err = "";
    const code = await kitUpdate({
      global: false,
      cwd: proj,
      asker: NOT_A_TERMINAL,
      npmViewOverride: {
        [BOX]: npmView(["1.0.0", "1.1.0"]),
        [OTHER]: npmView(["1.0.0", "1.1.0"]),
      },
      npmSpecOverride: {
        [BOX]: npmFolder(BOX, "1.1.0"),
        [OTHER]: path.join(root, "npm", "missing"),
      },
    });
    expect(code).toBe(1);
    expect(err).toContain(`Kit '${OTHER}'`);
    expect(out).not.toContain("Updated");
    expect(lockText()).toBe(before);
  });

  it("an update asking for more permissions needs druck approve", async () => {
    await addNpm(BOX, npmFolder(BOX, "1.0.0"));
    out = "";
    const code = await kitUpdate({
      global: false,
      cwd: proj,
      asker: NOT_A_TERMINAL,
      npmViewOverride: { [BOX]: npmView(["1.0.0", "1.2.0"]) },
      npmSpecOverride: { [BOX]: npmFolder(BOX, "1.2.0", NET_FILES, { network: true }) },
    });
    expect(code).toBe(0);
    expect(out).toContain(`Kit '${BOX}' wants to: use the network. Run druck approve to allow it.`);
    const project = loadProject(path.join(proj, "druckform.yaml"));
    const { kits } = installedKitsOf(project.file, project.kits);
    expect(kitsNeedingApproval(kits).map((k) => k.name)).toEqual([BOX]);
  });

  it("update <name> of a kit not in the list fails", async () => {
    expect(await kitUpdate({ name: "nope", global: false, cwd: proj, asker: NOT_A_TERMINAL })).toBe(
      1,
    );
    expect(err).toBe(`Kit 'nope' is not listed in ${path.join(proj, "druckform.yaml")}.\n`);
  });

  it("update <name> moves only that kit", async () => {
    await addNpm(BOX, npmFolder(BOX, "1.0.0"));
    await addNpm(OTHER, npmFolder(OTHER, "1.0.0"));
    out = "";
    const code = await kitUpdate({
      name: OTHER,
      global: false,
      cwd: proj,
      asker: NOT_A_TERMINAL,
      npmViewOverride: {
        [BOX]: npmView(["1.0.0", "1.1.0"]),
        [OTHER]: npmView(["1.0.0", "1.1.0"]),
      },
      npmSpecOverride: { [BOX]: npmFolder(BOX, "1.1.0"), [OTHER]: npmFolder(OTHER, "1.1.0") },
    });
    expect(code).toBe(0);
    expect(out).toContain(`Updated '${OTHER}' 1.0.0 → 1.1.0.\n`);
    expect(locked(BOX)?.version).toBe("1.0.0");
    expect(locked(OTHER)?.version).toBe("1.1.0");
  });

  it("-g updates the user-wide list", async () => {
    await addNpm(BOX, npmFolder(BOX, "1.0.0"), true);
    out = "";
    const code = await kitUpdate({
      global: true,
      cwd: proj,
      asker: NOT_A_TERMINAL,
      npmViewOverride: { [BOX]: npmView(["1.0.0", "1.2.0"]) },
      npmSpecOverride: { [BOX]: npmFolder(BOX, "1.2.0") },
    });
    expect(code).toBe(0);
    expect(out).toContain(`Updated '${BOX}' 1.0.0 → 1.2.0.\n`);
    const userLock = readLockfile(path.join(root, "home", "kits.lock"));
    expect(userLock.get(BOX)?.version).toBe("1.2.0");
    expect(fs.existsSync(lockPath())).toBe(false);
  });

  it("a lockfile record that cannot be written is a warning, not a failure", async () => {
    await addNpm(BOX, npmFolder(BOX, "1.0.0"));
    // A folder where the record file goes makes writing it fail.
    fs.rmSync(path.join(root, "home", "lockfiles.yaml"), { force: true });
    fs.mkdirSync(path.join(root, "home", "lockfiles.yaml"));
    out = "";
    err = "";
    const code = await kitUpdate({
      global: false,
      cwd: proj,
      asker: NOT_A_TERMINAL,
      npmViewOverride: { [BOX]: npmView(["1.0.0", "1.2.0"]) },
      npmSpecOverride: { [BOX]: npmFolder(BOX, "1.2.0") },
    });
    expect(code).toBe(0);
    expect(locked(BOX)?.version).toBe("1.2.0");
    expect(err).toContain(`Could not record ${lockPath()} in `);
    expect(err.trim().split("\n")).toHaveLength(1);
  });
});
