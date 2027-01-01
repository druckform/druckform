import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { kitNew } from "../../src/kit/author/new.js";
import { checkKit, DRUCKFORM_VERSION } from "../../src/kit/install/check.js";

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kit-new-"));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const NAME = "@acme/druckform-kit";

describe("kitNew", () => {
  it("creates a kit that passes checkKit", async () => {
    const { created } = kitNew({ name: NAME, skill: false, cwd: tmp });
    const dir = path.join(tmp, "druckform-kit");
    const rel = created.map((f) => path.relative(dir, f)).sort();
    expect(rel).toEqual(
      [
        "README.md",
        "components/druckform-box.ts",
        "example.md",
        "kit.yaml",
        "package.json",
        "templates/druckform/template.yaml",
      ].sort(),
    );
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    const [major, minor] = DRUCKFORM_VERSION.split(".");
    expect(pkg).toEqual({
      name: NAME,
      version: "0.1.0",
      files: ["templates", "components", "kit.yaml"],
      druckform: { versions: [`${major}.${minor}`], permissions: {}, latex: [] },
    });
    const example = fs.readFileSync(path.join(dir, "example.md"), "utf8");
    expect(example).toContain(`use: "${NAME}"`);
    expect(example).toContain(`template: "${NAME}"`);
    expect(example).toContain(":::druckform-box");
    const result = await checkKit(dir, NAME);
    expect(result).toMatchObject({ name: NAME, version: "0.1.0", hasCode: true, warnings: [] });
  });

  it("puts the kit under kit/ and writes the skill", async () => {
    const dir = path.join(tmp, "out");
    kitNew({ name: NAME, dir, skill: true, cwd: tmp });
    await checkKit(path.join(dir, "kit"), NAME);
    const skill = fs.readFileSync(path.join(dir, "skill", "SKILL.md"), "utf8");
    expect(skill).toContain("name: druckform-kit");
    expect(skill).toContain("druck kit add -g file:");
    expect(skill).toContain("kit.tgz");
    expect(skill).toContain(`druck kit add user:${NAME}`);
    expect(skill.split("\n").length).toBeLessThan(30);
  });

  it("rejects an invalid name and a non-empty folder", () => {
    expect(() => kitNew({ name: "Bad Name", skill: false, cwd: tmp })).toThrow(
      "'Bad Name' is not a valid npm package name.",
    );
    fs.mkdirSync(path.join(tmp, "taken"));
    fs.writeFileSync(path.join(tmp, "taken", "x"), "");
    expect(() => kitNew({ name: "taken", skill: false, cwd: tmp })).toThrow(
      `${path.join(tmp, "taken")} already exists and is not empty.`,
    );
  });

  it("prints the created files as JSON from the CLI", () => {
    const cli = path.resolve(import.meta.dirname, "../../dist/cli.js");
    const out = execFileSync(process.execPath, [cli, "kit", "new", "acme-kit", "--json"], {
      cwd: tmp,
      encoding: "utf8",
      env: { ...process.env, DRUCKFORM_HOME: tmp },
    });
    const { created } = JSON.parse(out);
    expect(
      created.map((f: string) => path.join(path.basename(path.dirname(f)), path.basename(f))),
    ).toContain(path.join("acme-kit", "package.json"));
    const bad = spawnSync(process.execPath, [cli, "kit", "new", "Bad Name"], {
      cwd: tmp,
      encoding: "utf8",
    });
    expect(bad.status).toBe(1);
  });
});
