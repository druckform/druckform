import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { componentYaml, writeFiles } from "../helpers/temp-kit.js";

const CLI = path.resolve(import.meta.dirname, "../../dist/cli.js");
const hasTectonic = spawnSync("tectonic", ["--version"]).status === 0;

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-short-")));
  writeFiles(root, {
    "druckform.yaml": "template: acme\n",
    "templates/acme/template.yaml": "name: acme\nextends: base\n",
    "components/signature.component.yaml": componentYaml("signature"),
    "2026/offer.md": "---\ntitle: Offer\n---\n\n# Offer\n\n:::signature\n:::\n",
    "2026/with space.md": "Text\n",
  });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function druck(cwd: string, ...args: string[]) {
  const env = { ...process.env };
  Reflect.deleteProperty(env, "DRUCKFORM_TEMPLATES_DIR");
  Reflect.deleteProperty(env, "DRUCK_ENGINE");
  return spawnSync("node", [CLI, ...args], { cwd, env, encoding: "utf8" });
}

describe("druck lint", () => {
  it("takes the document as an argument or with --in", () => {
    const short = druck(root, "lint", "2026/offer.md", "--json");
    const long = druck(root, "lint", "--in", "2026/offer.md", "--json");
    expect(short.status).toBe(0);
    expect(JSON.parse(short.stdout)).toMatchObject({ ok: true });
    expect(JSON.parse(short.stdout)).toEqual(JSON.parse(long.stdout));
  });

  it("reads a document with a space in its name", () => {
    const { status, stdout } = druck(root, "lint", "2026/with space.md", "--json");
    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ ok: true });
  });

  it("reports naming the document twice as a usage error", () => {
    const { status, stderr } = druck(root, "lint", "a.md", "--in", "a.md");
    expect(status).toBe(1);
    expect(stderr).toContain("Name the document once: either `druck lint a.md` or `--in a.md`.");
    expect(stderr).not.toMatch(/\n\s+at /);
  });

  it("reports a missing document name as a usage error", () => {
    const { status, stderr } = druck(root, "lint");
    expect(status).toBe(1);
    expect(stderr).toContain("Name the document, e.g. `druck lint offer.md`.");
    expect(stderr).not.toMatch(/\n\s+at /);
  });
});

describe("druck render", () => {
  it("reports a missing document as JSON", () => {
    const { status, stdout } = druck(root, "render", "missing.md", "--engine", "local", "--json");
    expect(status).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({ status: "error" });
  });

  it("refuses to replace the document", () => {
    const { status, stderr } = druck(root, "render", "offer.pdf", "--engine", "local");
    expect(status).toBe(1);
    expect(stderr).toContain("The PDF would replace the document offer.pdf.");
    expect(stderr).not.toMatch(/\n\s+at /);
  });

  it("asks for a document", () => {
    const { status, stderr } = druck(root, "render", "--engine", "local");
    expect(status).toBe(1);
    expect(stderr).toContain("Name the document, e.g. `druck render offer.md`.");
  });

  it.skipIf(!hasTectonic).each([
    ["the project folder", "", "2026/offer.md"],
    ["a folder of the project", "2026", "offer.md"],
    ["outside the project", "..", "druckform-short/2026/offer.md"],
  ])(
    "renders the project's document from %s",
    (_where, cwdRel, doc) => {
      const out = path.join(root, "2026/offer.pdf");
      fs.rmSync(out, { force: true });
      const cwd = cwdRel === ".." ? path.dirname(root) : path.join(root, cwdRel);
      const arg = cwdRel === ".." ? path.join(path.basename(root), "2026/offer.md") : doc;
      const { status, stderr } = druck(cwd, "render", arg, "--engine", "local");
      expect(stderr).toContain("project:");
      expect(status).toBe(0);
      expect(fs.existsSync(out)).toBe(true);
    },
    120_000,
  );
});
