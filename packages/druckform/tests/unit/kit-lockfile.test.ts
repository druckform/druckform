import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type LockedKit,
  lockfileOf,
  lockMatches,
  readLockfile,
  resolvedFileSource,
  writeLockfile,
} from "../../src/kit/install/lockfile.js";
import { parseKitSource } from "../../src/kit/install/sources.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";

const EXAMPLE = `lockfileVersion: 1
kits:
  "@acme/druckform-kit":
    version: 1.2.3
    resolved: "npm:@acme/druckform-kit@1.2.3"
    registry: "https://registry.npmjs.org/"
    integrity: "sha512-abc"
    permissions: { network: true }
  "@acme/letters-kit":
    version: 2.0.1
    resolved: "git+https://git.acme.dev/letters.git#0123456789abcdef0123456789abcdef01234567"
    ref: v2.0.1
    integrity: "sha512-def"
    permissions: {}
  "@me/draft-kit":
    resolved: "file:../draft-kit"
    permissions: {}
`;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "lock-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function decl(name: string, spec: string) {
  return { name, spec, source: parseKitSource(spec, dir) };
}

describe("lockfile", () => {
  it("names the lockfile next to the kit list", () => {
    expect(lockfileOf("/p/druckform.yaml")).toBe("/p/druckform.lock");
    expect(lockfileOf("/h/.druckform/kits.yaml")).toBe("/h/.druckform/kits.lock");
  });

  it("is empty when missing", () => {
    expect(readLockfile(path.join(dir, "none.lock")).size).toBe(0);
  });

  it("round-trips the spec example, sorted by name", () => {
    const file = path.join(dir, "druckform.lock");
    fs.writeFileSync(file, EXAMPLE);
    const kits = readLockfile(file);
    expect([...kits.keys()]).toEqual(["@acme/druckform-kit", "@acme/letters-kit", "@me/draft-kit"]);
    expect(kits.get("@acme/druckform-kit")?.permissions).toEqual({
      ...NO_PERMISSIONS,
      network: true,
    });
    const shuffled = new Map([...kits].reverse());
    writeLockfile(file, shuffled);
    const text = fs.readFileSync(file, "utf8");
    expect(text.startsWith("lockfileVersion: 1\n")).toBe(true);
    expect(text.indexOf("@acme/druckform-kit")).toBeLessThan(text.indexOf("@acme/letters-kit"));
    expect(text.indexOf("@acme/letters-kit")).toBeLessThan(text.indexOf("@me/draft-kit"));
    expect(text.indexOf("version:")).toBeLessThan(text.indexOf("resolved:"));
    expect(text.indexOf("registry:")).toBeLessThan(text.indexOf("integrity:"));
    expect(text.indexOf("ref:")).toBeLessThan(text.indexOf("integrity: sha512-def"));
    expect(readLockfile(file)).toEqual(kits);
    const again = path.join(dir, "again.lock");
    writeLockfile(again, readLockfile(file));
    expect(fs.readFileSync(again, "utf8")).toBe(text);
  });

  it("rejects another lockfileVersion and bad entries, naming the file", () => {
    const file = path.join(dir, "x.lock");
    fs.writeFileSync(file, "lockfileVersion: 2\nkits: {}\n");
    expect(() => readLockfile(file)).toThrow(/lockfileVersion/);
    expect(() => readLockfile(file)).toThrow(/x\.lock/);
    fs.writeFileSync(file, "lockfileVersion: 1\nkits:\n  a: { version: 1.0.0 }\n");
    expect(() => readLockfile(file)).toThrow(/x\.lock.*resolved/);
  });
});

describe("user references", () => {
  it("a user entry is written as only 'resolved: user' and reads back", () => {
    const file = path.join(dir, "druckform.lock");
    writeLockfile(
      file,
      new Map([
        ["@acme/x-kit", { name: "@acme/x-kit", resolved: "user", permissions: NO_PERMISSIONS }],
      ]),
    );
    expect(fs.readFileSync(file, "utf8")).toBe(
      "lockfileVersion: 1\nkits:\n  '@acme/x-kit':\n    resolved: user\n",
    );
    expect(readLockfile(file).get("@acme/x-kit")).toEqual({
      name: "@acme/x-kit",
      resolved: "user",
      permissions: NO_PERMISSIONS,
    });
  });

  it("matches a user declaration only with resolved: user", () => {
    const locked: LockedKit = { name: "k", resolved: "user", permissions: NO_PERMISSIONS };
    expect(lockMatches(decl("k", "user"), locked, dir)).toBe(true);
    expect(lockMatches(decl("k", "user"), { ...locked, resolved: "file:x.tgz" }, dir)).toBe(false);
  });
});

describe("lockMatches", () => {
  const base: LockedKit = { name: "k", resolved: "", permissions: NO_PERMISSIONS };

  it("npm: the locked version must satisfy the range", () => {
    const locked = { ...base, version: "1.2.3", resolved: "npm:k@1.2.3" };
    expect(lockMatches(decl("k", "^1.2.0"), locked, dir)).toBe(true);
    expect(lockMatches(decl("k", "^1.2.0"), { ...locked, version: "2.0.0" }, dir)).toBe(false);
  });

  it("git: same url and ref", () => {
    const spec = "git+https://h.dev/r.git#v2";
    const locked = { ...base, resolved: "git+https://h.dev/r.git#abc123", ref: "v2" };
    expect(lockMatches(decl("k", spec), locked, dir)).toBe(true);
    expect(lockMatches(decl("k", "git+https://h.dev/r.git#v3"), locked, dir)).toBe(false);
    expect(lockMatches(decl("k", "git+https://h.dev/other.git#v2"), locked, dir)).toBe(false);
  });

  it("folder: a lock in a/ with a kit beside it is relative and follows the folder", () => {
    const a = path.join(dir, "a");
    fs.mkdirSync(a);
    const draft = path.join(dir, "draft");
    fs.mkdirSync(draft);
    const resolved = resolvedFileSource("folder", draft, a);
    expect(resolved).toBe("file:../draft");
    const file = path.join(a, "druckform.lock");
    writeLockfile(file, new Map([["k", { ...base, resolved }]]));
    expect(fs.readFileSync(file, "utf8")).toContain("resolved: file:../draft");
    const locked = readLockfile(file).get("k") as LockedKit;
    expect(locked.resolved).toBe("file:../draft");
    expect(lockMatches(decl("k", `file:${draft}`), locked, a)).toBe(true);
    const moved = path.join(dir, "moved");
    fs.mkdirSync(moved);
    expect(lockMatches(decl("k", `file:${moved}`), locked, a)).toBe(false);
    fs.rmSync(draft, { recursive: true });
    expect(lockMatches(decl("k", `file:${moved}`), locked, a)).toBe(false);
  });
});
