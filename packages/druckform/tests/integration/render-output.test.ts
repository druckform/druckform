import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeFiles } from "../helpers/temp-kit.js";

const CLI = path.resolve(import.meta.dirname, "../../dist/cli.js");
const hasTectonic = spawnSync("tectonic", ["--version"]).status === 0;
const OWN_PDF = "my own bytes";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-output-")));
  writeFiles(root, {
    "offer.md": "# Offer\n",
    "broken.md": "# Broken\n\n:::nosuchcomponent\n:::\n",
    "document.md": "# Mine\n",
    "document.pdf": OWN_PDF,
  });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function druck(...args: string[]) {
  const env = { ...process.env };
  Reflect.deleteProperty(env, "DRUCKFORM_TEMPLATES_DIR");
  Reflect.deleteProperty(env, "DRUCK_ENGINE");
  return spawnSync("node", [CLI, ...args], { cwd: root, env, encoding: "utf8" });
}
const at = (rel: string) => path.join(root, rel);

describe("the output folder", () => {
  it.skipIf(!hasTectonic)("keeps a document.pdf of the user", () => {
    const { status } = druck("render", "offer.md", "--engine", "local");
    expect(status).toBe(0);
    expect(fs.readFileSync(at("document.pdf"), "utf8")).toBe(OWN_PDF);
    expect(fs.existsSync(at("document.log"))).toBe(false);
    expect(fs.existsSync(at("offer.pdf"))).toBe(true);
  });

  it.skipIf(!hasTectonic)("keeps it when the render fails in LaTeX", () => {
    writeFiles(root, { "bad.md": "![x](nothere.png)\n" });
    expect(druck("render", "bad.md", "--engine", "local").status).toBe(1);
    expect(fs.readFileSync(at("document.pdf"), "utf8")).toBe(OWN_PDF);
    expect(fs.existsSync(at("document.log"))).toBe(false);
  });

  it.skipIf(!hasTectonic)("does not let the log replace an --out without .pdf", () => {
    const { status } = druck("render", "offer.md", "--out", "result", "--engine", "local");
    expect(status).toBe(0);
    expect(fs.readFileSync(at("result"), "utf8")).toMatch(/^%PDF/);
  });

  it.skipIf(!hasTectonic)("creates a missing folder for --out", () => {
    const { status } = druck(
      "render",
      "offer.md",
      "--out",
      "dist/sub/offer.pdf",
      "--engine",
      "local",
    );
    expect(status).toBe(0);
    expect(fs.existsSync(at("dist/sub/offer.pdf"))).toBe(true);
  });

  it("reports an output folder that is a file as a finding", () => {
    writeFiles(root, { dist: "a file" });
    const { status, stdout, stderr } = druck(
      "render",
      "offer.md",
      "--out",
      "dist/offer.pdf",
      "--engine",
      "local",
      "--json",
    );
    expect(status).toBe(1);
    const contract = JSON.parse(stdout);
    expect(contract.error.findings).toEqual([
      expect.objectContaining({ severity: "error", component: "document" }),
    ]);
    expect(contract.error.summary).toContain("dist");
    expect(stderr).not.toMatch(/\n\s+at /);
  });

  it("reports it for preview-component too", () => {
    writeFiles(root, { dist: "a file" });
    const { status, stdout } = druck(
      "preview-component",
      "-t",
      "base",
      "--name",
      "callout",
      "--out",
      "dist/p.pdf",
      "--engine",
      "local",
      "--json",
    );
    expect(status).toBe(1);
    expect(JSON.parse(stdout).error.summary).toContain("dist");
  });
});

describe("druck new", () => {
  it("reports an error as a message only", () => {
    const { status, stdout, stderr } = druck("new", "component", "--name", "q");
    expect(status).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).not.toMatch(/\n\s+at /);
    expect(stderr.trim().length).toBeGreaterThan(0);
  });

  it("reports an existing template the same way", () => {
    expect(druck("new", "template", "--name", "t1").status).toBe(0);
    const { status, stdout, stderr } = druck("new", "template", "--name", "t1");
    expect(status).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("already exists");
    expect(stderr).not.toMatch(/\n\s+at /);
  });
});
