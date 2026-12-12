import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { glossaryFiles } from "../../src/engine/glossary-mounts.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function doc(body: string): string {
  fs.writeFileSync(path.join(dir, "d.md"), body);
  return "d.md";
}

describe("glossaryFiles", () => {
  it("resolves a string path against the document directory", () => {
    const p = doc("---\nglossary: ../shared/g.yaml\n---\n# x\n");
    expect(glossaryFiles(p, dir)).toEqual([path.resolve(dir, "../shared/g.yaml")]);
  });

  it("resolves a list and keeps spaces", () => {
    const p = doc("---\nglossary:\n  - a.yaml\n  - shared dir/g.yaml\n---\n# x\n");
    expect(glossaryFiles(p, dir)).toEqual([
      path.join(dir, "a.yaml"),
      path.join(dir, "shared dir", "g.yaml"),
    ]);
  });

  it("resolves relative to the document, not cwd", () => {
    fs.mkdirSync(path.join(dir, "sub"));
    fs.writeFileSync(path.join(dir, "sub", "d.md"), "---\nglossary: g.yaml\n---\n");
    expect(glossaryFiles("sub/d.md", dir)).toEqual([path.join(dir, "sub", "g.yaml")]);
  });

  it("returns [] for missing file, malformed YAML, non-string list, or no key", () => {
    expect(glossaryFiles("nope.md", dir)).toEqual([]);
    expect(glossaryFiles(doc("---\nglossary: [a\n  : : b\n---\n"), dir)).toEqual([]);
    expect(glossaryFiles(doc("---\nglossary:\n  - k: v\n---\n"), dir)).toEqual([]);
    expect(glossaryFiles(doc("---\ntitle: T\n---\n"), dir)).toEqual([]);
  });
});
