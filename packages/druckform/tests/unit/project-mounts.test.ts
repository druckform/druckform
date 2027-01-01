import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { projectMountDirs } from "../../src/engine/project-mounts.js";
import { writeFiles } from "../helpers/temp-kit.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("projectMountDirs", () => {
  it("returns [] without a project", () => {
    expect(projectMountDirs(dir)).toEqual([]);
  });

  it("returns the folder of the project above the start folder", () => {
    writeFiles(dir, { "offers/druckform.yaml": "template: acme\n", "offers/2026/offer.md": "" });
    expect(projectMountDirs(path.join(dir, "offers/2026"))).toEqual([path.join(dir, "offers")]);
  });

  it("adds the folder of a style file outside the project", () => {
    writeFiles(dir, {
      "offers/druckform.yaml": "style: ../brand/brand.yaml\n",
      "brand/brand.yaml": "",
    });
    expect(projectMountDirs(path.join(dir, "offers"))).toEqual([
      path.join(dir, "offers"),
      path.join(dir, "brand"),
    ]);
  });

  // Docker would create it.
  it.each([
    ["missing", {}],
    ["a file", { brand: "" }],
  ])("leaves out the folder of the style file when it is %s", (_, files) => {
    writeFiles(dir, { "offers/druckform.yaml": "style: ../brand/brand.yaml\n", ...files });
    expect(projectMountDirs(path.join(dir, "offers"))).toEqual([path.join(dir, "offers")]);
  });

  it.each([
    ["invalid YAML", "template: [a\n"],
    ["an unknown key", "styel: ../brand/brand.yaml\n"],
  ])("returns only the project folder for a file with %s", (_, content) => {
    writeFiles(dir, { "druckform.yaml": content });
    expect(projectMountDirs(dir)).toEqual([dir]);
  });
});
