import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ROOT, syncDocsVersion, versionProblems } from "../../scripts/sync-docs-version.mjs";

describe("version numbers in the documentation", () => {
  it("name the version in package.json", () => {
    expect(versionProblems(ROOT)).toEqual([]);
  });
});

describe("sync-docs-version", () => {
  let root: string;
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

  const page = [
    "docker run ghcr.io/druckform/druckform:0.8.0 render a.md",
    "npm install -g @druckform/core@0.8.0",
    '{ "druckform": { "versions": ["0.8"] } }',
    "druck kit add ./menu-kit-0.8.0.tgz",
  ].join("\n");

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "docs-version-"));
    write("packages/druckform/package.json", '{ "version": "0.9.1" }');
    write("README.md", "# druckform\n");
    write("packages/druckform/README.md", "# druckform\n");
    write("docs/reference/docker.md", page);
    write("docs/superpowers/old.md", page);
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("names file, line and both versions", () => {
    const fix = "Run `node packages/druckform/scripts/sync-docs-version.mjs`.";
    expect(versionProblems(root)).toEqual([
      `docs/reference/docker.md:1: 'druckform:0.8.0' should be 'druckform:0.9.1'. ${fix}`,
      `docs/reference/docker.md:2: '@druckform/core@0.8.0' should be '@druckform/core@0.9.1'. ${fix}`,
      `docs/reference/docker.md:3: '"versions": ["0.8"]' should be '"versions": ["0.9"]'. ${fix}`,
    ]);
  });

  it("updates the pages and leaves other numbers and the design notes alone", () => {
    expect(syncDocsVersion(root)).toEqual(["docs/reference/docker.md"]);
    expect(versionProblems(root)).toEqual([]);
    expect(read("docs/reference/docker.md").split("\n")).toEqual([
      "docker run ghcr.io/druckform/druckform:0.9.1 render a.md",
      "npm install -g @druckform/core@0.9.1",
      '{ "druckform": { "versions": ["0.9"] } }',
      "druck kit add ./menu-kit-0.8.0.tgz",
    ]);
    expect(read("docs/superpowers/old.md")).toBe(page);
    expect(syncDocsVersion(root)).toEqual([]);
  });
});
