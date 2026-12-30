import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitOutdated, type OutdatedRow, outdatedRows } from "../../src/kit/install/update.js";
import { writeFiles } from "../helpers/temp-kit.js";

// No network: git reads file:// repositories made here, npm versions come from the test hook.

let root: string;
let proj: string;
let out: string;
let err: string;

beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-outdated-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
  proj = path.join(root, "proj");
  fs.mkdirSync(proj, { recursive: true });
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
  fs.rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    { cwd, encoding: "utf8" },
  ).trim();
}

/** A bare repository with tags v1.0.0, v1.1.0, v2.0.0 and a branch main; returns its URL. */
function makeRemote(): { url: string; work: string; first: string } {
  const work = path.join(root, "work");
  const bare = path.join(root, "remote.git");
  writeFiles(work, { "package.json": '{"name":"git-kit","version":"1.0.0"}' });
  git(work, "init", "-q", "-b", "main");
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "one");
  const first = git(work, "rev-parse", "HEAD");
  git(work, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
  for (const v of ["1.1.0", "2.0.0"]) {
    git(work, "commit", "-q", "--allow-empty", "-m", v);
    git(work, "tag", `v${v}`);
  }
  git(work, "tag", "not-a-version");
  git(root, "clone", "-q", "--bare", work, bare);
  git(work, "remote", "add", "origin", bare);
  return { url: `file://${bare}`, work, first };
}

function writeProject(kits: Record<string, string>, lock: Record<string, Record<string, string>>) {
  const kitLines = Object.entries(kits).map(([n, s]) => `  "${n}": ${s === "user" ? s : `"${s}"`}`);
  writeFiles(proj, {
    "druckform.yaml": `template: report\nkits:\n${kitLines.join("\n")}\n`,
    "druckform.lock": `lockfileVersion: 1\nkits:\n${Object.entries(lock)
      .map(
        ([n, e]) =>
          `  "${n}":\n${Object.entries(e)
            .map(([k, v]) => `    ${k}: "${v}"`)
            .join("\n")}\n    permissions: {}`,
      )
      .join("\n")}\n`,
  });
}

const NPM_VIEW = {
  "npm-kit": JSON.stringify({
    versions: ["1.0.0", "1.2.0", "2.0.0"],
    "dist-tags": { latest: "2.0.0" },
  }),
};

const rowOf = (rows: OutdatedRow[], name: string) => rows.find((r) => r.name === name);

describe("druck kit outdated", () => {
  it("lists newer tags, a moved branch, npm wanted/latest, pinned and user-wide kits", async () => {
    const { url, work, first } = makeRemote();
    git(work, "commit", "-q", "--allow-empty", "-m", "later");
    git(work, "push", "-q", "origin", "main");
    const head = git(work, "rev-parse", "HEAD");
    const commit = "a".repeat(40);
    writeProject(
      {
        "tag-kit": `git+${url}#v1.0.0`,
        "branch-kit": `git+${url}#main`,
        "npm-kit": "^1.0.0",
        "commit-kit": `git+${url}#${commit}`,
        "file-kit": "file:./vendor/x.tgz",
        "shared-kit": "user",
      },
      {
        "tag-kit": { version: "1.0.0", resolved: `git+${url}#${first}`, ref: "v1.0.0" },
        "branch-kit": { version: "1.0.0", resolved: `git+${url}#${first}`, ref: "main" },
        "npm-kit": {
          version: "1.0.0",
          resolved: "npm:npm-kit@1.0.0",
          registry: "https://registry.example.test/",
        },
        "commit-kit": { version: "1.0.0", resolved: `git+${url}#${commit}`, ref: commit },
        "file-kit": { version: "1.0.0", resolved: "file:vendor/x.tgz" },
        "shared-kit": { resolved: "user" },
      },
    );
    const rows = await outdatedRows({ global: false, cwd: proj, npmViewOverride: NPM_VIEW });
    expect(rowOf(rows, "tag-kit")).toEqual({
      name: "tag-kit",
      source: "git-tag",
      locked: "v1.0.0",
      newer: ["v1.1.0", "v2.0.0"],
    });
    expect(rowOf(rows, "branch-kit")).toEqual({
      name: "branch-kit",
      source: "git-branch",
      locked: first.slice(0, 7),
      head: head.slice(0, 7),
      moved: true,
    });
    expect(rowOf(rows, "npm-kit")).toEqual({
      name: "npm-kit",
      source: "npm",
      locked: "1.0.0",
      wanted: "1.2.0",
      latest: "2.0.0",
    });
    expect(rowOf(rows, "commit-kit")).toEqual({ name: "commit-kit", source: "pinned" });
    expect(rowOf(rows, "file-kit")).toEqual({ name: "file-kit", source: "pinned" });
    expect(rowOf(rows, "shared-kit")).toEqual({ name: "shared-kit", source: "user-wide" });
    expect(rows.map((r) => r.name)).toEqual([
      "tag-kit",
      "branch-kit",
      "npm-kit",
      "commit-kit",
      "file-kit",
      "shared-kit",
    ]);
  });

  it("a branch that did not move is not marked", async () => {
    const { url, work } = makeRemote();
    const head = git(work, "rev-parse", "HEAD");
    writeProject(
      { "branch-kit": `git+${url}#main` },
      { "branch-kit": { version: "1.0.0", resolved: `git+${url}#${head}`, ref: "main" } },
    );
    const rows = await outdatedRows({ global: false, cwd: proj });
    expect(rows).toEqual([
      {
        name: "branch-kit",
        source: "git-branch",
        locked: head.slice(0, 7),
        head: head.slice(0, 7),
        moved: false,
      },
    ]);
  });

  it("a tag written as refs/tags/… lists the newer tags by their short names", async () => {
    const { url, first } = makeRemote();
    writeProject(
      { "tag-kit": `git+${url}#refs/tags/v1.0.0` },
      {
        "tag-kit": {
          version: "1.0.0",
          resolved: `git+${url}#${first}`,
          ref: "refs/tags/v1.0.0",
        },
      },
    );
    const rows = await outdatedRows({ global: false, cwd: proj });
    expect(rows).toEqual([
      { name: "tag-kit", source: "git-tag", locked: "v1.0.0", newer: ["v1.1.0", "v2.0.0"] },
    ]);
  });

  it("an unreachable git kit is reported and the others still print", async () => {
    const gone = `file://${path.join(root, "gone.git")}`;
    writeProject(
      { "gone-kit": `git+${gone}#v1.0.0`, "file-kit": "file:./x.tgz" },
      {
        "gone-kit": { version: "1.0.0", resolved: `git+${gone}#${"b".repeat(40)}`, ref: "v1.0.0" },
        "file-kit": { version: "1.0.0", resolved: "file:x.tgz" },
      },
    );
    const rows = await outdatedRows({ global: false, cwd: proj });
    const gonerow = rowOf(rows, "gone-kit");
    expect(gonerow?.source).toBe("unreachable");
    const reason = (gonerow as { reason: string }).reason;
    expect(reason).toMatch(/^fatal: /);
    expect(reason).not.toContain("\n");
    expect(rowOf(rows, "file-kit")).toEqual({ name: "file-kit", source: "pinned" });

    expect(await kitOutdated({ global: false, cwd: proj, json: false })).toBe(0);
    expect(out).toMatch(/^Kit\s+Locked\s+Wanted\s+Latest\/Newer/);
    expect(out).toContain(`unreachable: ${reason}`);
    expect(out).toMatch(/file-kit\s+pinned/);
    expect(err).toBe("");
  });

  it("--json prints one JSON array of the rows", async () => {
    const { url } = makeRemote();
    writeProject(
      { "tag-kit": `git+${url}#v1.1.0`, "npm-kit": "^1.0.0" },
      {
        "tag-kit": { version: "1.0.0", resolved: `git+${url}#${"c".repeat(40)}`, ref: "v1.1.0" },
        "npm-kit": { version: "1.2.0", resolved: "npm:npm-kit@1.2.0", registry: "https://r.test/" },
      },
    );
    let written = "";
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      written += String(s);
      return true;
    });
    const code = await kitOutdated({
      global: false,
      cwd: proj,
      json: true,
      npmViewOverride: NPM_VIEW,
    });
    expect(code).toBe(0);
    expect(JSON.parse(written)).toEqual([
      { name: "tag-kit", source: "git-tag", locked: "v1.1.0", newer: ["v2.0.0"] },
      { name: "npm-kit", source: "npm", locked: "1.2.0", wanted: "1.2.0", latest: "2.0.0" },
    ]);
    expect(out).toBe("");
    expect(err).toBe("");
  });

  it("-g lists the user-wide kits", async () => {
    writeFiles(path.join(root, "home"), {
      "kits.yaml": 'kits:\n  "npm-kit": "^1.0.0"\n',
      "kits.lock":
        'lockfileVersion: 1\nkits:\n  "npm-kit":\n    version: "1.0.0"\n    resolved: "npm:npm-kit@1.0.0"\n    permissions: {}\n',
    });
    writeProject({ "file-kit": "file:./x.tgz" }, {});
    const rows = await outdatedRows({ global: true, cwd: proj, npmViewOverride: NPM_VIEW });
    expect(rows).toEqual([
      { name: "npm-kit", source: "npm", locked: "1.0.0", wanted: "1.2.0", latest: "2.0.0" },
    ]);
  });
});
