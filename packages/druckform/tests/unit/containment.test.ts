import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  classifyPaths,
  landlockArgs,
  SYSTEM_READ_PATHS,
  tectonicCacheDir,
} from "../../src/latex/containment.js";

describe("landlockArgs", () => {
  const args = landlockArgs({
    tectonic: "/usr/local/bin/tectonic",
    readable: [
      { path: "/usr", kind: "dir" },
      { path: "/w/logo.png", kind: "file" },
    ],
    writable: ["/tmp/druckform-x", "/root/.cache/Tectonic"],
    tectonicArgs: ["--untrusted", "/tmp/druckform-x/document.tex"],
  });
  it("starts with no-new-privs and handles only the Linux 5.13 (ABI 1) fs rights", () => {
    expect(args.slice(0, 3)).toEqual([
      "--no-new-privs",
      "--landlock-access",
      "fs:execute,write-file,read-file,read-dir,remove-dir,remove-file,make-char,make-dir,make-reg,make-sock,make-fifo,make-block,make-sym",
    ]);
  });
  it("uses no right newer than Landlock ABI 1 in any rule", () => {
    for (const a of args.filter((x) => x.startsWith("path-beneath:"))) {
      expect(a).not.toMatch(/refer|truncate/);
    }
  });
  it("lets only Tectonic run", () => {
    expect(args).toContain("path-beneath:execute,read-file:/usr/local/bin/tectonic");
  });
  it("gives folders read-dir and files read-file only", () => {
    expect(args).toContain("path-beneath:read-file,read-dir:/usr");
    expect(args).toContain("path-beneath:read-file:/w/logo.png");
  });
  it("gives the writable folders the write rights", () => {
    expect(args).toContain(
      "path-beneath:read-file,read-dir,write-file,make-reg,make-dir,remove-file,remove-dir:/tmp/druckform-x",
    );
  });
  it("ends with tectonic and its arguments", () => {
    expect(args.slice(-3)).toEqual([
      "/usr/local/bin/tectonic",
      "--untrusted",
      "/tmp/druckform-x/document.tex",
    ]);
  });
  it("puts every rule after its own --landlock-rule flag", () => {
    for (const [i, a] of args.entries()) {
      if (a.startsWith("path-beneath:")) expect(args[i - 1]).toBe("--landlock-rule");
    }
  });
  it("orders execute, readable, writable rules", () => {
    const rules = args.filter((a) => a.startsWith("path-beneath:"));
    expect(rules.map((r) => r.split(":").pop())).toEqual([
      "/usr/local/bin/tectonic",
      "/usr",
      "/w/logo.png",
      "/tmp/druckform-x",
      "/root/.cache/Tectonic",
    ]);
  });
});

describe("classifyPaths", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-containment-"));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("drops missing paths, dedupes, and tells files from folders", () => {
    const file = path.join(tmp, "a.png");
    const dir = path.join(tmp, "fonts");
    fs.writeFileSync(file, "x");
    fs.mkdirSync(dir);
    expect(classifyPaths([file, file, dir, path.join(tmp, "missing.png")])).toEqual([
      { path: file, kind: "file" },
      { path: dir, kind: "dir" },
    ]);
  });
});

describe("tectonicCacheDir", () => {
  it("prefers TECTONIC_CACHE_DIR", () =>
    expect(tectonicCacheDir({ TECTONIC_CACHE_DIR: "/c" }, "/h")).toBe("/c"));
  it("uses XDG_CACHE_HOME", () =>
    expect(tectonicCacheDir({ XDG_CACHE_HOME: "/x" }, "/h")).toBe("/x/Tectonic"));
  it("falls back to ~/.cache", () =>
    expect(tectonicCacheDir({}, "/root")).toBe("/root/.cache/Tectonic"));
});

describe("SYSTEM_READ_PATHS", () => {
  it("lists the system paths Tectonic needs", () => {
    expect(SYSTEM_READ_PATHS).toEqual([
      "/usr",
      "/etc/fonts",
      "/var/cache/fontconfig",
      "/etc/ssl",
      "/etc/ca-certificates",
      "/etc/resolv.conf",
      "/etc/hosts",
      "/etc/nsswitch.conf",
      "/etc/host.conf",
    ]);
  });
});
