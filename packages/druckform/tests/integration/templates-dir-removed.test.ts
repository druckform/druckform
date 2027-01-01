import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newTemplate } from "../../src/commands/scaffold.js";

const CLI = path.resolve(import.meta.dirname, "../../dist/cli.js");
const MESSAGE =
  "DRUCKFORM_TEMPLATES_DIR is no longer supported. Put the templates into a project's templates/ folder, or make them a kit: druck kit new <name>, move the templates into its templates/ folder, then druck kit add -g file:<kit folder> to use it in all your documents.";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "df-tpldir-")));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function druck(value: string, ...args: string[]) {
  const env = { ...process.env, DRUCKFORM_TEMPLATES_DIR: value };
  Reflect.deleteProperty(env, "DRUCK_ENGINE");
  return spawnSync("node", [CLI, ...args], { cwd: root, env, encoding: "utf8" });
}

describe("DRUCKFORM_TEMPLATES_DIR", () => {
  it.each([
    ["a folder", "/x"],
    ["empty", ""],
  ])("stops every command when set (%s)", (_label, value) => {
    const { status, stdout, stderr } = druck(value, "templates");
    expect(status).toBe(1);
    expect(stderr).toBe(`${MESSAGE}\n`);
    expect(stdout).toBe("");
  });

  it("stops a command before it checks its arguments", () => {
    const { status, stderr } = druck("/x", "components");
    expect(status).toBe(1);
    expect(stderr).toBe(`${MESSAGE}\n`);
  });
});

describe("druck new template", () => {
  it("fails outside a project and creates nothing", () => {
    expect(() => newTemplate({ name: "acme", cwd: root })).toThrow(/druck kit new/);
    expect(fs.readdirSync(root)).toEqual([]);
  });

  it("writes into the project's templates/ folder", () => {
    fs.writeFileSync(path.join(root, "druckform.yaml"), "template: base\n");
    fs.mkdirSync(path.join(root, "sub"));
    const { dir, file } = newTemplate({ name: "acme", cwd: path.join(root, "sub") });
    expect(dir).toBe(path.join(root, "templates", "acme"));
    expect(fs.existsSync(file)).toBe(true);
  });
});
