import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFiles } from "../helpers/temp-kit.js";

const CLI = path.resolve(import.meta.dirname, "../../dist/cli.js");

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-notex-")));
  writeFiles(root, { "plain.md": "Text\n", "bin/.keep": "" });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** Runs the CLI with a PATH that has no tectonic (node itself is started by absolute path). */
function druck(...args: string[]) {
  const env = { ...process.env, PATH: path.join(root, "bin") };
  Reflect.deleteProperty(env, "DRUCKFORM_TEMPLATES_DIR");
  Reflect.deleteProperty(env, "DRUCK_ENGINE");
  return spawnSync(process.execPath, [CLI, ...args], { cwd: root, env, encoding: "utf8" });
}

describe("without tectonic", () => {
  it("render --json reports a finding and exits 1", () => {
    const { status, stdout, stderr } = druck(
      "render",
      "--in",
      "plain.md",
      "--out",
      "o.pdf",
      "--engine",
      "local",
      "--json",
    );
    expect(status).toBe(1);
    const contract = JSON.parse(stdout);
    expect(contract.status).toBe("error");
    expect(contract.error.findings).toEqual([
      expect.objectContaining({ severity: "error", component: "document" }),
    ]);
    expect(contract.error.summary).toContain("'tectonic' not found");
    expect(stderr).not.toMatch(/\n\s+at /);
  });

  it("render in text mode has no stack trace", () => {
    const { status, stderr } = druck(
      "render",
      "--in",
      "plain.md",
      "--out",
      "o.pdf",
      "--engine",
      "local",
    );
    expect(status).toBe(1);
    expect(stderr).toContain("'tectonic' not found");
    expect(stderr).not.toMatch(/\n\s+at /);
  });

  it("preview-component --json reports a finding and exits 1", () => {
    const { status, stdout } = druck(
      "preview-component",
      "-t",
      "base",
      "--name",
      "callout",
      "--out",
      "p.pdf",
      "--engine",
      "local",
      "--json",
    );
    expect(status).toBe(1);
    expect(JSON.parse(stdout).error.summary).toContain("'tectonic' not found");
  });
});
