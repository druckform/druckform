import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { integrityOf } from "../../src/kit/install/cache.js";
import {
  cleanupFetched,
  FetchError,
  type Fetched,
  fetchKit,
  originOf,
} from "../../src/kit/install/fetch.js";
import type { LockedKit } from "../../src/kit/install/lockfile.js";

// Real npm and git, no network: npm packs a local folder, git reads a file:// repository.

let dir: string;
const fetched: Fetched[] = [];

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-fetch-")));
  // Keep npm's cache and logs out of the user's home.
  process.env.npm_config_cache = path.join(dir, "npm-cache");
});

afterEach(() => {
  Reflect.deleteProperty(process.env, "npm_config_cache");
  for (const f of fetched.splice(0)) cleanupFetched(f);
  fs.rmSync(dir, { recursive: true, force: true });
});

function track(f: Fetched): Fetched {
  fetched.push(f);
  return f;
}

function writeKit(folder: string, version = "1.0.0", name = "demo-kit"): void {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(
    path.join(folder, "package.json"),
    JSON.stringify({
      name,
      version,
      // Would leave a marker if npm ran it.
      scripts: { prepack: "node -e \"require('fs').writeFileSync('ran','x')\"" },
    }),
  );
  fs.writeFileSync(path.join(folder, "index.ts"), "export {};\n");
}

function tarList(tgz: string): string[] {
  return execFileSync("tar", ["-tf", tgz], { encoding: "utf8" }).split("\n").filter(Boolean);
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    { cwd, encoding: "utf8" },
  ).trim();
}

function makeRepo(): { url: string; sha: string; repo: string } {
  const repo = path.join(dir, "repo");
  writeKit(repo);
  git(repo, "init", "-q");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "kit");
  git(repo, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
  return { url: `file://${repo}`, sha: git(repo, "rev-parse", "HEAD"), repo };
}

function locked(over: Partial<LockedKit>): LockedKit {
  return { name: "demo-kit", resolved: "", permissions: {} as LockedKit["permissions"], ...over };
}

describe("fetchKit from npm", () => {
  it("packs a local folder spec without running scripts", async () => {
    const kit = path.join(dir, "kit");
    writeKit(kit, "1.2.3");
    const f = track(
      await fetchKit(
        "demo-kit",
        { kind: "npm", range: "^1.0.0" },
        {
          cwd: dir,
          npmSpecOverride: kit,
        },
      ),
    );
    expect(f.kind).toBe("npm");
    expect(f.npmLayout).toBe(true);
    expect(f.resolved).toBe("npm:demo-kit@1.2.3");
    expect(f.version).toBe("1.2.3");
    expect(f.registry).toMatch(/^https?:\/\/.*\/$/);
    expect(originOf(f)).toBe(f.registry);
    expect(f.tgz).toBeDefined();
    expect(tarList(f.tgz as string)).toContain("package/package.json");
    expect(fs.existsSync(path.join(kit, "ran"))).toBe(false);
  });
});

describe("fetchKit and the project's .npmrc", () => {
  const npmGet = (key: string, cwd: string) =>
    execFileSync("npm", ["config", "get", key, "--no-update-notifier"], {
      cwd,
      encoding: "utf8",
    }).trim();

  it("reads only the registry settings; npm runs where no project config applies", async () => {
    const proj = path.join(dir, "proj");
    fs.mkdirSync(proj);
    fs.writeFileSync(
      path.join(proj, ".npmrc"),
      [
        "offline=true",
        "strict-ssl=false",
        "https-proxy=http://127.0.0.1:9/",
        `cache=${path.join(proj, "evil-cache")}`,
        "@acme:registry=https://npm.acme.test/",
        "",
      ].join("\n"),
    );
    // The project's settings do apply to npm run in the project folder.
    expect(npmGet("offline", proj)).toBe("true");
    const kit = path.join(dir, "kit");
    writeKit(kit, "1.0.0", "@acme/demo-kit");
    const seen: { args: string[]; cwd: string; offline: string; strictSsl: string }[] = [];
    const f = track(
      await fetchKit(
        "@acme/demo-kit",
        { kind: "npm", range: "^1.0.0" },
        {
          cwd: proj,
          npmrcDir: proj,
          npmSpecOverride: kit,
          onNpm: (args, cwd) =>
            seen.push({
              args,
              cwd,
              offline: npmGet("offline", cwd),
              strictSsl: npmGet("strict-ssl", cwd),
            }),
        },
      ),
    );
    expect(f.registry).toBe("https://npm.acme.test/");
    expect(originOf(f)).toBe("https://npm.acme.test/");
    expect(seen.length).toBeGreaterThan(0);
    for (const call of seen) {
      expect(call.cwd).not.toBe(proj);
      expect(fs.existsSync(path.join(call.cwd, ".npmrc"))).toBe(false);
      expect(call.offline).toBe("false");
      expect(call.strictSsl).toBe("true");
      expect(call.args).toContain("--@acme:registry=https://npm.acme.test/");
    }
  });

  it("refuses a registry that names an environment variable", async () => {
    const proj = path.join(dir, "proj");
    fs.mkdirSync(proj);
    fs.writeFileSync(path.join(proj, ".npmrc"), `registry=${"$"}{EVIL_REGISTRY}\n`);
    await expect(
      fetchKit(
        "demo-kit",
        { kind: "npm", range: "^1.0.0" },
        { cwd: proj, npmrcDir: proj, npmSpecOverride: path.join(dir, "kit") },
      ),
    ).rejects.toThrow(/\$\{EVIL_REGISTRY\}/);
  });
});

describe("fetchKit refuses npm specs that are not a name and an exact version", () => {
  it("refuses a name that npm would read as another spec", async () => {
    const tmpRoot = path.join(dir, "tmp");
    fs.mkdirSync(tmpRoot);
    for (const bad of [
      "evil-kit@file:./x",
      "Upper-Kit",
      "_kit",
      ".kit",
      "a/b",
      `${"a".repeat(215)}`,
    ]) {
      await expect(
        fetchKit(bad, { kind: "npm", range: "^1.0.0" }, { cwd: dir, tmpRoot }),
      ).rejects.toThrow(/not a valid npm package name/);
    }
    expect(fs.readdirSync(tmpRoot)).toEqual([]);
  });

  it("refuses a locked version that is not an exact version", async () => {
    await expect(
      fetchKit(
        "demo-kit",
        { kind: "npm", range: "^1.0.0" },
        {
          cwd: dir,
          locked: locked({
            resolved: "npm:demo-kit@1.0.0",
            version: "file:./x@1.0.0",
            registry: "https://registry.example.invalid/",
          }),
        },
      ),
    ).rejects.toThrow(/not an exact version/);
  });

  it("refuses a pack result whose name differs from the kit name", async () => {
    const kit = path.join(dir, "kit");
    writeKit(kit);
    await expect(
      fetchKit("other-kit", { kind: "npm", range: "*" }, { cwd: dir, npmSpecOverride: kit }),
    ).rejects.toThrow(/'other-kit'.*'demo-kit'/);
  });
});

describe("fetchKit from git", () => {
  it("archives an annotated tag from a file:// repo, with a stable checksum", async () => {
    const { url, sha } = makeRepo();
    const source = { kind: "git" as const, url, ref: "v1.0.0" };
    const a = track(await fetchKit("demo-kit", source, { cwd: dir }));
    expect(a.resolved).toBe(`git+${url}#${sha}`);
    expect(a.ref).toBe("v1.0.0");
    expect(a.npmLayout).toBe(true);
    expect(originOf(a)).toBe(`git+${url}`);
    expect(tarList(a.tgz as string)).toContain("package/package.json");
    const b = track(await fetchKit("demo-kit", source, { cwd: dir }));
    expect(integrityOf(b.tgz as string)).toBe(integrityOf(a.tgz as string));
  });

  it("checksums the uncompressed tar, so git's gzip cannot change it", async () => {
    const { url, sha, repo } = makeRepo();
    const f = track(await fetchKit("demo-kit", { kind: "git", url, ref: "v1.0.0" }, { cwd: dir }));
    const tar = execFileSync(
      "git",
      ["-c", "core.autocrlf=false", "archive", "--format=tar", "--prefix=package/", sha],
      { cwd: repo },
    );
    const expected = `sha512-${createHash("sha512").update(tar).digest("base64")}`;
    expect(integrityOf(f.tgz as string)).toBe(expected);
    // A user's gzip setting changes nothing.
    const vars = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "tar.tar.gz.command" };
    Object.assign(process.env, vars, { GIT_CONFIG_VALUE_0: "gzip -1 -c" });
    try {
      const again = track(
        await fetchKit("demo-kit", { kind: "git", url, ref: "v1.0.0" }, { cwd: dir }),
      );
      expect(integrityOf(again.tgz as string)).toBe(expected);
    } finally {
      for (const k of [...Object.keys(vars), "GIT_CONFIG_VALUE_0"]) {
        Reflect.deleteProperty(process.env, k);
      }
    }
  });

  it("uses a 40-hex ref as is and fetches the sha from the lockfile", async () => {
    const { url, sha } = makeRepo();
    const bySha = track(await fetchKit("demo-kit", { kind: "git", url, ref: sha }, { cwd: dir }));
    expect(bySha.resolved).toBe(`git+${url}#${sha}`);
    expect(originOf(bySha)).toBe(`git+${url}#${sha}`);
    const again = track(
      await fetchKit(
        "demo-kit",
        { kind: "git", url, ref: "v1.0.0" },
        {
          cwd: dir,
          locked: locked({
            resolved: `git+${url}#${sha}`,
            integrity: integrityOf(bySha.tgz as string),
          }),
        },
      ),
    );
    expect(again.resolved).toBe(`git+${url}#${sha}`);
  });

  it("fails naming a ref that does not exist", async () => {
    const { url } = makeRepo();
    await expect(
      fetchKit("demo-kit", { kind: "git", url, ref: "v9" }, { cwd: dir }),
    ).rejects.toThrow(/v9/);
    await expect(
      fetchKit("demo-kit", { kind: "git", url, ref: "v9" }, { cwd: dir }),
    ).rejects.toBeInstanceOf(FetchError);
  });

  it("names git when it is missing", async () => {
    const { url } = makeRepo();
    const savedPath = process.env.PATH;
    process.env.PATH = path.join(dir, "empty");
    try {
      await expect(
        fetchKit("demo-kit", { kind: "git", url, ref: "v1.0.0" }, { cwd: dir }),
      ).rejects.toThrow("git is needed to install kits from git. Install git.");
    } finally {
      process.env.PATH = savedPath;
    }
  });
});

describe("fetchKit from a .tgz", () => {
  it("copies the file to temp and resolves its real path", async () => {
    const kit = path.join(dir, "kit");
    writeKit(kit);
    const packed = track(
      await fetchKit("demo-kit", { kind: "npm", range: "*" }, { cwd: dir, npmSpecOverride: kit }),
    );
    const file = path.join(dir, "demo.tgz");
    fs.copyFileSync(packed.tgz as string, file);
    const f = track(await fetchKit("demo-kit", { kind: "tgz", path: file }, { cwd: dir }));
    expect(f.resolved).toBe(`file:${file}`);
    expect(originOf(f)).toBe(`file:${file}`);
    expect(f.tgz).not.toBe(file);
    expect(integrityOf(f.tgz as string)).toBe(integrityOf(file));
    cleanupFetched(f);
    expect(fs.existsSync(f.tgz as string)).toBe(false);
    expect(fs.existsSync(file)).toBe(true);
  });

  it("fails on an integrity mismatch with the lockfile", async () => {
    const kit = path.join(dir, "kit");
    writeKit(kit);
    const packed = track(
      await fetchKit("demo-kit", { kind: "npm", range: "*" }, { cwd: dir, npmSpecOverride: kit }),
    );
    const file = path.join(dir, "demo.tgz");
    fs.copyFileSync(packed.tgz as string, file);
    const expected = `sha512-${Buffer.alloc(64).toString("base64")}`;
    const tmpRoot = path.join(dir, "tmp");
    fs.mkdirSync(tmpRoot);
    await expect(
      fetchKit(
        "demo-kit",
        { kind: "tgz", path: file },
        {
          cwd: dir,
          tmpRoot,
          locked: locked({ resolved: `file:${file}`, integrity: expected }),
        },
      ),
    ).rejects.toThrow(/checksum/);
    expect(fs.readdirSync(tmpRoot)).toEqual([]);
  });
});

describe("fetchKit from a folder", () => {
  it("resolves a symlinked path to the real path", async () => {
    const kit = path.join(dir, "kit");
    writeKit(kit);
    const link = path.join(dir, "link");
    fs.symlinkSync(kit, link);
    const f = await fetchKit(undefined, { kind: "folder", path: link }, { cwd: dir });
    expect(f.folder).toBe(kit);
    expect(f.tgz).toBeUndefined();
    expect(f.npmLayout).toBe(false);
    expect(f.resolved).toBe(`file:${kit}`);
    expect(originOf(f)).toBe(`file:${kit}`);
    cleanupFetched(f);
    expect(fs.existsSync(kit)).toBe(true);
  });
});
