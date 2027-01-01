import { describe, expect, test } from "vitest";
import { druckformHome } from "../../src/home.js";
import {
  maxSatisfying,
  parseAddSpec,
  parseKitDeclarations,
  parseKitSource,
  satisfies,
} from "../../src/kit/install/sources.js";

describe("parseKitSource", () => {
  test("npm range", () =>
    expect(parseKitSource("^1.2.0", "/p")).toEqual({ kind: "npm", range: "^1.2.0" }));
  test("git with tag", () =>
    expect(parseKitSource("git+https://h/r.git#v2.0.1", "/p")).toEqual({
      kind: "git",
      url: "https://h/r.git",
      ref: "v2.0.1",
    }));
  test("git without ref is an error", () =>
    expect(() => parseKitSource("git+https://h/r.git", "/p")).toThrow(/tag or commit/));
  test("file .tgz relative to the yaml", () =>
    expect(parseKitSource("file:./v/k-1.0.0.tgz", "/p")).toEqual({
      kind: "tgz",
      path: "/p/v/k-1.0.0.tgz",
    }));
  test("file folder", () =>
    expect(parseKitSource("file:../draft", "/p/q")).toEqual({ kind: "folder", path: "/p/draft" }));
  test("invalid range is an error", () =>
    expect(() => parseKitSource("not a range!", "/p")).toThrow(/version range/));
});

describe("parseKitDeclarations", () => {
  test("object form with alias", () =>
    expect(
      parseKitDeclarations({ "@a/brand-kit": { source: "^3.0.0", alias: "brand" } }, "f"),
    ).toEqual([
      {
        name: "@a/brand-kit",
        source: { kind: "npm", range: "^3.0.0" },
        spec: "^3.0.0",
        alias: "brand",
      },
    ]));
  test("duplicate alias is an error", () =>
    expect(() =>
      parseKitDeclarations(
        {
          "@a/x-kit": { source: "^1.0.0", alias: "x" },
          "@b/y-kit": { source: "^1.0.0", alias: "x" },
        },
        "f",
      ),
    ).toThrow(/alias 'x'/));
  test("an alias equal to another kit's short name is an error", () =>
    expect(() =>
      parseKitDeclarations(
        { "@a/x-kit": "^1.0.0", "@b/y-kit": { source: "^1.0.0", alias: "x" } },
        "f",
      ),
    ).toThrow(/alias 'x'/));
  test("string form, absent value and bad shapes", () => {
    expect(parseKitDeclarations(undefined, "f")).toEqual([]);
    expect(() => parseKitDeclarations(3, "/d/druckform.yaml")).toThrow(/druckform.yaml.*'kits'/);
    expect(() => parseKitDeclarations({ k: 3 }, "f")).toThrow(/f: kit 'k'/);
    expect(() => parseKitDeclarations({ k: { source: "^1.0.0", extra: 1 } }, "f")).toThrow(
      /kit 'k'.*'extra'/,
    );
  });
  test("relative file paths resolve against the yaml folder", () =>
    expect(parseKitDeclarations({ k: "file:./k.tgz" }, "/d/druckform.yaml")[0]?.source).toEqual({
      kind: "tgz",
      path: "/d/k.tgz",
    }));
});

describe("user references", () => {
  test("'user' as text or source is a reference to the user-wide list", () => {
    expect(parseKitSource("user", "/p")).toEqual({ kind: "user" });
    expect(
      parseKitDeclarations(
        { "@acme/x-kit": "user", "@acme/y-kit": { source: "user", alias: "y" } },
        "/p/druckform.yaml",
      ),
    ).toEqual([
      { name: "@acme/x-kit", source: { kind: "user" }, spec: "user" },
      { name: "@acme/y-kit", source: { kind: "user" }, spec: "user", alias: "y" },
    ]);
  });
  test("add takes user:<name>", () => {
    expect(parseAddSpec("user:@acme/x-kit", "/p")).toEqual({
      name: "@acme/x-kit",
      source: { kind: "user" },
    });
    expect(() => parseAddSpec("user:", "/p")).toThrow(/user:/);
    expect(() => parseAddSpec("user:not a name", "/p")).toThrow(/user:/);
  });
});

describe("parseAddSpec", () => {
  test("bare and scoped names are npm with a known name", () => {
    expect(parseAddSpec("@a/b-kit", "/p")).toEqual({
      name: "@a/b-kit",
      source: { kind: "npm", range: "*" },
    });
    expect(parseAddSpec("b-kit@^1.0.0", "/p")).toEqual({
      name: "b-kit",
      source: { kind: "npm", range: "^1.0.0" },
    });
    expect(parseAddSpec("@a/b-kit@1.2.3", "/p").name).toBe("@a/b-kit");
  });
  test("git, file and tgz give no name", () => {
    expect(parseAddSpec("git+https://h/r.git#v1", "/p")).toEqual({
      source: { kind: "git", url: "https://h/r.git", ref: "v1" },
    });
    expect(parseAddSpec("file:./a.tgz", "/p")).toEqual({
      source: { kind: "tgz", path: "/p/a.tgz" },
    });
    expect(parseAddSpec("./v/a.tgz", "/p").source).toEqual({ kind: "tgz", path: "/p/v/a.tgz" });
  });
});

describe("semver", () => {
  test.each([
    ["1.2.3", "1.2.3", true],
    ["1.2.4", "1.2.3", false],
    ["1.9.0", "^1.2.0", true],
    ["2.0.0", "^1.2.0", false],
    ["0.2.5", "^0.2.0", true],
    ["0.3.0", "^0.2.0", false],
    ["1.2.9", "~1.2.0", true],
    ["1.3.0", "~1.2.0", false],
    ["1.5.0", ">=1.2.0 <2.0.0", true],
    ["2.0.0", ">=1.2.0 <2.0.0", false],
    ["1.4.0", "1.x", true],
    ["1.4.2", "1.4", true],
    ["3.0.0", "1.x || 3.x", true],
    ["9.9.9", "*", true],
    ["1.0.0-beta.1", "^1.0.0", false],
    ["1.0.0-beta.1", "1.0.0-beta.1", true],
  ])("satisfies(%s, %s) is %s", (v, r, ok) => expect(satisfies(v, r)).toBe(ok));
  test("maxSatisfying", () => {
    expect(maxSatisfying(["1.2.0", "1.10.0", "2.0.0", "1.9.0"], "^1.0.0")).toBe("1.10.0");
    expect(maxSatisfying(["2.0.0"], "^1.0.0")).toBeUndefined();
  });
});

describe("druckformHome", () => {
  test("honours DRUCKFORM_HOME", () => {
    process.env.DRUCKFORM_HOME = "/tmp/h";
    expect(druckformHome()).toBe("/tmp/h");
    Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
    expect(druckformHome()).toMatch(/\.druckform$/);
  });
});
