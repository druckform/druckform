import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  knownLockfiles,
  recordLockfile,
  UnreadableFile,
} from "../../src/kit/install/known-lockfiles.js";

let root: string;
const home = () => process.env.DRUCKFORM_HOME as string;
const recordFile = () => path.join(home(), "lockfiles.yaml");

function lockIn(dir: string): string {
  const file = path.join(root, dir, "druckform.lock");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "lockfileVersion: 1\nkits: {}\n");
  return file;
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "known-lockfiles-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
});

afterEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  fs.rmSync(root, { recursive: true, force: true });
});

describe("known lockfiles", () => {
  it("nothing recorded and no kits.lock: empty", () => {
    expect(knownLockfiles()).toEqual({ existing: [], dropped: [] });
  });

  it("a lockfile recorded twice is listed once", () => {
    const a = lockIn("a");
    recordLockfile(a);
    recordLockfile(a);
    expect(knownLockfiles()).toEqual({ existing: [a], dropped: [] });
    expect(fs.readFileSync(recordFile(), "utf8").split(a).length).toBe(2);
  });

  it("a relative path is recorded as absolute", () => {
    const a = lockIn("a");
    recordLockfile(path.relative(process.cwd(), a));
    expect(knownLockfiles().existing).toEqual([a]);
  });

  it("a recorded lockfile that is gone is dropped from the record", () => {
    const a = lockIn("a");
    const b = lockIn("b");
    recordLockfile(a);
    recordLockfile(b);
    fs.rmSync(path.join(root, "b"), { recursive: true });
    expect(knownLockfiles()).toEqual({ existing: [a], dropped: [b] });
    expect(fs.readFileSync(recordFile(), "utf8")).not.toContain(b);
    expect(knownLockfiles()).toEqual({ existing: [a], dropped: [] });
  });

  it("the user-wide kits.lock counts without being recorded", () => {
    fs.mkdirSync(home(), { recursive: true });
    const userLock = path.join(home(), "kits.lock");
    fs.writeFileSync(userLock, "lockfileVersion: 1\nkits: {}\n");
    const a = lockIn("a");
    recordLockfile(a);
    expect(knownLockfiles().existing.sort()).toEqual([a, userLock].sort());
  });

  it("a malformed record is unreadable, and recording leaves it untouched", () => {
    fs.mkdirSync(home(), { recursive: true });
    fs.writeFileSync(recordFile(), "[nope\n");
    expect(() => knownLockfiles()).toThrow(UnreadableFile);
    expect(() => knownLockfiles()).toThrow(recordFile());
    expect(() => recordLockfile(lockIn("a"))).toThrow(UnreadableFile);
    expect(fs.readFileSync(recordFile(), "utf8")).toBe("[nope\n");
  });

  it("a record that is not a list is unreadable", () => {
    fs.mkdirSync(home(), { recursive: true });
    fs.writeFileSync(recordFile(), "a: 1\n");
    expect(() => knownLockfiles()).toThrow(UnreadableFile);
  });

  it("a record that cannot be read is unreadable", () => {
    fs.mkdirSync(recordFile(), { recursive: true });
    expect(() => knownLockfiles()).toThrow(UnreadableFile);
  });

  it.skipIf(process.getuid?.() === 0)(
    "a recorded lockfile that cannot be reached is unreadable, not dropped",
    () => {
      const a = lockIn("a");
      recordLockfile(a);
      const before = fs.readFileSync(recordFile(), "utf8");
      fs.chmodSync(path.join(root, "a"), 0o000);
      try {
        expect(() => knownLockfiles()).toThrow(a);
        expect(fs.readFileSync(recordFile(), "utf8")).toBe(before);
      } finally {
        fs.chmodSync(path.join(root, "a"), 0o755);
      }
    },
  );
});
