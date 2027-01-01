import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { integrityOf } from "../../src/kit/install/cache.js";
import {
  keepTarball,
  keptTarball,
  keptTarballs,
  tarballPath,
} from "../../src/kit/install/tarballs.js";

let dir: string;
let tgz: string;

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tarballs-")));
  process.env.DRUCKFORM_HOME = path.join(dir, "home");
  tgz = path.join(dir, "kit.tgz");
  fs.writeFileSync(tgz, "not really a tarball, but bytes to hash");
});

afterEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  for (const f of keptTarballsSafe()) fs.chmodSync(f, 0o644);
  fs.rmSync(dir, { recursive: true, force: true });
});

function keptTarballsSafe(): string[] {
  try {
    return keptTarballs();
  } catch {
    return [];
  }
}

describe("kept .tgz copies", () => {
  it("names the copy by the hex of the sha512 checksum", () => {
    const integrity = integrityOf(tgz);
    const hex = Buffer.from(integrity.slice("sha512-".length), "base64").toString("hex");
    expect(tarballPath(integrity)).toBe(path.join(dir, "home", "tarballs", `${hex}.tgz`));
  });

  it("refuses a checksum that is not sha512", () => {
    expect(() => tarballPath("sha1-abc")).toThrow(/sha512/);
  });

  it("keeps a read-only copy and finds it again", () => {
    const integrity = integrityOf(tgz);
    expect(keptTarball(integrity)).toBeUndefined();
    keepTarball(tgz, integrity);
    const kept = keptTarball(integrity);
    expect(kept).toBe(tarballPath(integrity));
    expect(fs.readFileSync(kept as string)).toEqual(fs.readFileSync(tgz));
    expect(fs.statSync(kept as string).mode & 0o222).toBe(0);
    expect(keptTarballs()).toEqual([kept]);
    // A second keep leaves the copy as it is.
    keepTarball(tgz, integrity);
    expect(keptTarballs()).toEqual([kept]);
  });

  it("ignores a kept copy that does not match", () => {
    const integrity = integrityOf(tgz);
    keepTarball(tgz, integrity);
    const kept = tarballPath(integrity);
    fs.chmodSync(kept, 0o644);
    fs.writeFileSync(kept, "other bytes");
    expect(keptTarball(integrity)).toBeUndefined();
    // Keeping again replaces the broken copy.
    keepTarball(tgz, integrity);
    expect(keptTarball(integrity)).toBe(kept);
  });

  it("refuses to keep a file whose checksum differs", () => {
    const other = path.join(dir, "other.tgz");
    fs.writeFileSync(other, "other bytes");
    expect(() => keepTarball(tgz, integrityOf(other))).toThrow(/checksum/);
    expect(keptTarballs()).toEqual([]);
  });

  it("lists only kept copies, not a copy being written or other files", () => {
    const integrity = integrityOf(tgz);
    keepTarball(tgz, integrity);
    const kept = tarballPath(integrity);
    fs.writeFileSync(`${kept}.tmp-0123456789ab`, "half a copy");
    fs.writeFileSync(path.join(path.dirname(kept), "notes.txt"), "x");
    expect(keptTarballs()).toEqual([kept]);
  });

  it("lists nothing when no copy was kept", () => {
    expect(keptTarballs()).toEqual([]);
  });
});
