import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cacheDir,
  integrityOf,
  quickCheckCached,
  storeInCache,
  verifyCached,
} from "../../src/kit/install/cache.js";
import { writeRawTgz } from "../helpers/raw-tar.js";

const ORIGIN = "https://registry.npmjs.org/";

let dir: string;
let tgz: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cache-"));
  process.env.DRUCKFORM_HOME = path.join(dir, "home");
  tgz = path.join(dir, "kit.tgz");
  writeRawTgz(tgz, [
    { path: "package/", type: "5" },
    { path: "package/package.json", body: '{"name":"@a/b-kit","version":"1.2.3"}' },
    { path: "package/lib/", type: "5" },
    { path: "package/lib/a.js", body: "a" },
    { path: "package/node_modules/", type: "5" },
    { path: "package/node_modules/a", type: "2", linkpath: "../lib" },
  ]);
});

function makeWritable(p: string): void {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) return;
  fs.chmodSync(p, st.isDirectory() ? 0o755 : 0o644);
  if (st.isDirectory()) for (const name of fs.readdirSync(p)) makeWritable(path.join(p, name));
}

afterEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  makeWritable(dir);
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("integrityOf", () => {
  it("is the sha512 of the file bytes, as npm writes it", () => {
    const expected = `sha512-${crypto.createHash("sha512").update(fs.readFileSync(tgz)).digest("base64")}`;
    expect(integrityOf(tgz)).toBe(expected);
  });
});

describe("cacheDir", () => {
  it("keeps the scope folder and adds 12 hex of the checksum and 32 of the origin", () => {
    const integrity = integrityOf(tgz);
    const hex = Buffer.from(integrity.slice("sha512-".length), "base64").toString("hex");
    const o = crypto.createHash("sha256").update(ORIGIN).digest("hex").slice(0, 32);
    const got = cacheDir("@a/b-kit", "1.2.3", integrity, ORIGIN);
    const leaf = `1.2.3-${hex.slice(0, 12)}-${o}`;
    expect(got).toBe(path.join(dir, "home", "kits", "@a", "b-kit", leaf));
  });

  it("gives another folder for the same kit from another origin", () => {
    const integrity = integrityOf(tgz);
    expect(cacheDir("@a/b-kit", "1.2.3", integrity, "file:/x/evil.tgz")).not.toBe(
      cacheDir("@a/b-kit", "1.2.3", integrity, ORIGIN),
    );
  });

  it("refuses names and versions that would leave the kits folder", () => {
    const integrity = integrityOf(tgz);
    expect(() => cacheDir("../evil", "1.0.0", integrity, ORIGIN)).toThrow(/name/);
    expect(() => cacheDir("@a/../../x", "1.0.0", integrity, ORIGIN)).toThrow(/name/);
    expect(() => cacheDir("ok", "../1", integrity, ORIGIN)).toThrow(/version/);
    expect(() => cacheDir("ok", "1.0.0", "sha1-abc", ORIGIN)).toThrow(/sha512/);
  });
});

describe("quickCheckCached", () => {
  it("is true right after storing", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    expect(quickCheckCached(stored, ORIGIN)).toBe(true);
  });

  it("is false after a file is deleted", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    fs.chmodSync(path.join(stored, "lib"), 0o755);
    fs.rmSync(path.join(stored, "lib/a.js"));
    expect(quickCheckCached(stored, ORIGIN)).toBe(false);
  });

  it("is false after a file changes size", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    fs.chmodSync(path.join(stored, "lib/a.js"), 0o644);
    fs.writeFileSync(path.join(stored, "lib/a.js"), "longer");
    expect(quickCheckCached(stored, ORIGIN)).toBe(false);
  });

  it("misses an edit of the same size, which only verifyCached sees (documented limit)", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    fs.chmodSync(path.join(stored, "lib/a.js"), 0o644);
    fs.writeFileSync(path.join(stored, "lib/a.js"), "b");
    expect(quickCheckCached(stored, ORIGIN)).toBe(true);
    expect(verifyCached(stored, ORIGIN)).toBe(false);
  });

  it("is false when the folder or the digest file is missing or unreadable", () => {
    expect(quickCheckCached(path.join(dir, "nothing"), ORIGIN)).toBe(false);
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    const digest = path.join(stored, ".druckform-digest");
    fs.chmodSync(stored, 0o755);
    fs.chmodSync(digest, 0o644);
    fs.writeFileSync(digest, "garbage");
    expect(quickCheckCached(stored, ORIGIN)).toBe(false);
    fs.rmSync(digest);
    expect(quickCheckCached(stored, ORIGIN)).toBe(false);
  });
});

/** A folder stored for `other`, moved to where ORIGIN's copy belongs (an origin-hash collision). */
function storedForOtherOrigin(other: string): string {
  const integrity = integrityOf(tgz);
  const foreign = storeInCache(tgz, "@a/b-kit", "1.2.3", integrity, true, other);
  const target = cacheDir("@a/b-kit", "1.2.3", integrity, ORIGIN);
  fs.renameSync(foreign, target);
  return target;
}

describe("the origin file", () => {
  const OTHER = "git+https://evil.example/kit.git";

  it("holds the exact origin and is covered by the digest", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    expect(fs.readFileSync(path.join(stored, ".druckform-origin"), "utf8")).toBe(ORIGIN);
    expect(fs.readFileSync(path.join(stored, ".druckform-digest"), "utf8")).toContain(
      "\t.druckform-origin\n",
    );
  });

  it("makes a folder for another origin fail both checks", () => {
    const target = storedForOtherOrigin(OTHER);
    expect(quickCheckCached(target, ORIGIN)).toBe(false);
    expect(verifyCached(target, ORIGIN)).toBe(false);
    expect(quickCheckCached(target, OTHER)).toBe(true);
    expect(verifyCached(target, OTHER)).toBe(true);
  });

  it("fails the quick check when edited to another origin of the same length", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    const file = path.join(stored, ".druckform-origin");
    fs.chmodSync(file, 0o644);
    fs.writeFileSync(file, ORIGIN.replace("n", "m"));
    expect(quickCheckCached(stored, ORIGIN)).toBe(false);
  });

  it("is missing: the folder is not used", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    fs.chmodSync(stored, 0o755);
    fs.rmSync(path.join(stored, ".druckform-origin"));
    expect(quickCheckCached(stored, ORIGIN)).toBe(false);
    expect(verifyCached(stored, ORIGIN)).toBe(false);
  });

  it("names another origin: storing replaces the folder", () => {
    const target = storedForOtherOrigin(OTHER);
    expect(storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN)).toBe(target);
    expect(fs.readFileSync(path.join(target, ".druckform-origin"), "utf8")).toBe(ORIGIN);
    expect(verifyCached(target, ORIGIN)).toBe(true);
  });
});

describe("storeInCache", () => {
  it("stores a read-only, verified copy", () => {
    const integrity = integrityOf(tgz);
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrity, true, ORIGIN);
    expect(stored).toBe(cacheDir("@a/b-kit", "1.2.3", integrity, ORIGIN));
    expect(fs.readFileSync(path.join(stored, "lib/a.js"), "utf8")).toBe("a");
    expect(fs.lstatSync(path.join(stored, "node_modules/a")).isSymbolicLink()).toBe(true);
    expect(() => fs.accessSync(stored, fs.constants.W_OK)).toThrow();
    expect(() => fs.accessSync(path.join(stored, "lib/a.js"), fs.constants.W_OK)).toThrow();
    expect(fs.statSync(path.join(stored, "lib/a.js")).mode & 0o777).toBe(0o444);
    expect(fs.statSync(path.join(stored, "lib")).mode & 0o777).toBe(0o555);
    expect(fs.readFileSync(path.join(stored, ".druckform-digest"), "utf8")).toBe(
      `${fs.readFileSync(path.join(stored, ".druckform-digest"), "utf8").slice(0, 64)}\n` +
        `${ORIGIN.length}\t.druckform-origin\n1\tlib/a.js\n37\tpackage.json\n`,
    );
    expect(fs.readFileSync(path.join(stored, ".druckform-digest"), "utf8")).toMatch(
      /^[0-9a-f]{64}\n/,
    );
    expect(verifyCached(stored, ORIGIN)).toBe(true);
    expect(fs.readdirSync(path.dirname(stored))).toEqual([path.basename(stored)]);
  });

  it("is no longer verified after a file is edited", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    const file = path.join(stored, "lib/a.js");
    fs.chmodSync(file, 0o644);
    fs.writeFileSync(file, "b");
    expect(verifyCached(stored, ORIGIN)).toBe(false);
  });

  it("is no longer verified after a file is deleted or added", () => {
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    fs.chmodSync(path.join(stored, "lib"), 0o755);
    fs.rmSync(path.join(stored, "lib/a.js"));
    expect(verifyCached(stored, ORIGIN)).toBe(false);
    fs.writeFileSync(path.join(stored, "lib/a.js"), "a");
    expect(verifyCached(stored, ORIGIN)).toBe(true);
    fs.writeFileSync(path.join(stored, "lib/extra.js"), "");
    expect(verifyCached(stored, ORIGIN)).toBe(false);
  });

  it("is not verified when the folder or the digest is missing", () => {
    expect(verifyCached(path.join(dir, "nothing"), ORIGIN)).toBe(false);
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrityOf(tgz), true, ORIGIN);
    fs.chmodSync(stored, 0o755);
    fs.rmSync(path.join(stored, ".druckform-digest"));
    expect(verifyCached(stored, ORIGIN)).toBe(false);
  });

  it("returns a verified folder without writing", () => {
    const integrity = integrityOf(tgz);
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrity, true, ORIGIN);
    const before = fs.statSync(path.join(stored, "lib/a.js")).ino;
    expect(storeInCache(tgz, "@a/b-kit", "1.2.3", integrity, true, ORIGIN)).toBe(stored);
    expect(fs.statSync(path.join(stored, "lib/a.js")).ino).toBe(before);
    expect(fs.readdirSync(path.dirname(stored))).toEqual([path.basename(stored)]);
  });

  it("replaces a folder that was changed after install", () => {
    const integrity = integrityOf(tgz);
    const stored = storeInCache(tgz, "@a/b-kit", "1.2.3", integrity, true, ORIGIN);
    const file = path.join(stored, "lib/a.js");
    fs.chmodSync(file, 0o644);
    fs.writeFileSync(file, "changed");
    expect(storeInCache(tgz, "@a/b-kit", "1.2.3", integrity, true, ORIGIN)).toBe(stored);
    expect(fs.readFileSync(file, "utf8")).toBe("a");
    expect(verifyCached(stored, ORIGIN)).toBe(true);
    expect(fs.readdirSync(path.dirname(stored))).toEqual([path.basename(stored)]);
  });

  it("refuses a tarball that does not match the checksum", () => {
    expect(() =>
      storeInCache(tgz, "@a/b-kit", "1.2.3", `sha512-${"A".repeat(86)}==`, true, ORIGIN),
    ).toThrow(/checksum/);
  });

  it("leaves nothing behind when unpacking fails", () => {
    const bad = path.join(dir, "bad.tgz");
    writeRawTgz(bad, [{ path: "package/f", type: "6" }]);
    expect(() => storeInCache(bad, "@a/b-kit", "1.0.0", integrityOf(bad), true, ORIGIN)).toThrow(
      /package\/f/,
    );
    const parent = path.join(dir, "home", "kits", "@a", "b-kit");
    expect(fs.existsSync(parent) ? fs.readdirSync(parent) : []).toEqual([]);
  });
});
