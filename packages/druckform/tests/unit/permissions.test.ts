import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  childEnv,
  childNodeArgs,
  covers,
  describePermissions,
  grantsAnything,
  NO_PERMISSIONS,
  parsePermissions,
} from "../../src/sandbox/permissions.js";

describe("parsePermissions", () => {
  it("treats nothing as no permissions", () => {
    expect(parsePermissions(undefined, "x")).toEqual(NO_PERMISSIONS);
    expect(parsePermissions(null, "x")).toEqual(NO_PERMISSIONS);
  });

  it("reads the declared keys", () => {
    expect(parsePermissions({ network: true, env: ["A_KEY"] }, "f.yaml")).toEqual({
      network: true,
      readProject: false,
      writeProject: false,
      programs: false,
      env: ["A_KEY"],
    });
  });

  it.each([
    [
      { net: true },
      "f.yaml: unknown key 'permissions.net'. Allowed: 'network', 'readProject', 'writeProject', 'programs', 'env'.",
    ],
    [{ network: "yes" }, "'permissions.network' must be true or false"],
    [{ env: "A" }, "'permissions.env' must be a list of environment variable names"],
    [{ env: ["a b"] }, "'permissions.env' must be a list of environment variable names"],
    [[], "'permissions' must be a map"],
  ])("rejects %j", (raw, message) => {
    expect(() => parsePermissions(raw, "f.yaml")).toThrow(message);
  });
});

describe("covers and grantsAnything", () => {
  it("compares flags", () => {
    const net = { ...NO_PERMISSIONS, network: true };
    expect(covers(net, NO_PERMISSIONS)).toBe(true);
    expect(covers(net, net)).toBe(true);
    expect(covers(net, { ...net, programs: true })).toBe(false);
  });

  it("compares env names", () => {
    const ab = { ...NO_PERMISSIONS, env: ["A", "B"] };
    expect(covers(ab, { ...NO_PERMISSIONS, env: ["B"] })).toBe(true);
    expect(covers(ab, { ...NO_PERMISSIONS, env: ["C"] })).toBe(false);
  });

  it("knows when nothing is granted", () => {
    expect(grantsAnything(NO_PERMISSIONS)).toBe(false);
    expect(grantsAnything({ ...NO_PERMISSIONS, env: ["A"] })).toBe(true);
    expect(grantsAnything(ALL_PERMISSIONS)).toBe(true);
  });
});

describe("describePermissions", () => {
  it("warns that programs can do anything", () => {
    const lines = describePermissions({ ...NO_PERMISSIONS, programs: true });
    expect(lines.some((l) => l.includes("can do anything you can"))).toBe(true);
    expect(describePermissions(NO_PERMISSIONS)).toEqual([]);
  });
});

describe("childNodeArgs", () => {
  const o = { readDirs: ["/k"], projectDir: "/p", nodeMajor: 26 };

  it("allows only reading the given folders without permissions", () => {
    expect(childNodeArgs(NO_PERMISSIONS, o)).toEqual([
      "--permission",
      "--max-old-space-size=512",
      "--no-warnings",
      "--allow-fs-read=/k",
    ]);
  });

  it("maps every permission on Node 26", () => {
    const args = childNodeArgs(ALL_PERMISSIONS, o);
    for (const a of [
      "--allow-net",
      "--allow-fs-read=/p",
      "--allow-fs-write=/p",
      "--allow-child-process",
    ]) {
      expect(args).toContain(a);
    }
    for (const a of ["--allow-worker", "--allow-addons", "--allow-wasi"]) {
      expect(args).not.toContain(a);
    }
  });

  it("leaves out --allow-net before Node 26", () => {
    const args = childNodeArgs(ALL_PERMISSIONS, { ...o, nodeMajor: 24 });
    expect(args).not.toContain("--allow-net");
    expect(args).toContain("--allow-child-process");
  });
});

describe("childEnv", () => {
  const env = { A: "1", B: "2", PATH: "/bin" };

  it("passes only the named variables", () => {
    expect(childEnv({ ...NO_PERMISSIONS, env: ["A"] }, env)).toEqual({ A: "1" });
  });

  it("adds PATH with programs", () => {
    expect(childEnv({ ...NO_PERMISSIONS, env: ["A"], programs: true }, env)).toEqual({
      A: "1",
      PATH: "/bin",
    });
  });

  it("skips unset variables", () => {
    expect(childEnv({ ...NO_PERMISSIONS, env: ["Z"] }, env)).toEqual({});
  });
});
