import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFiles } from "../helpers/temp-kit.js";

const CLI = path.resolve(import.meta.dirname, "../../dist/cli.js");
const hasTectonic = spawnSync("tectonic", ["--version"]).status === 0;

// A project component runs in a restricted process, whose console goes to druckform's stderr.
const NOISY = `import { Tex } from "@druckform/core";
import { z } from "zod";
console.log("log on load");
console.info("info on load");
console.debug("debug on load");
export const schema = z.object({});
export const meta = { name: "sig", description: "S", acceptsChildren: false };
export const render = () => {
  console.log("log on render");
  return Tex\`Signed\`;
};
`;
const ON_LOAD = ["log on load", "info on load", "debug on load"];

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-json-")));
  writeFiles(root, {
    "druckform.yaml": "",
    "components/sig.ts": NOISY,
    "plain.md": "Text\n",
    "signed.md": ":::sig\n:::\n",
  });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** Spawning the CLI is slow when the whole suite runs in parallel. */
const CLI_BUDGET = 120_000;

function druck(...args: string[]) {
  const env = { ...process.env };
  Reflect.deleteProperty(env, "DRUCKFORM_TEMPLATES_DIR");
  Reflect.deleteProperty(env, "DRUCK_ENGINE");
  return spawnSync("node", [CLI, ...args], {
    cwd: root,
    env,
    encoding: "utf8",
    timeout: CLI_BUDGET - 10_000,
  });
}

describe("a component that writes to the console", () => {
  it("leaves the JSON of lint alone, also when the document does not use it", {
    timeout: CLI_BUDGET,
  }, () => {
    const { status, stdout, stderr } = druck("lint", "--in", "plain.md", "--json");
    expect(JSON.parse(stdout)).toMatchObject({ ok: true });
    expect(status).toBe(0);
    for (const line of ON_LOAD) expect(stderr).toContain(line);
  });

  it.skipIf(!hasTectonic)(
    "leaves the JSON of render alone",
    () => {
      const args = ["--in", "signed.md", "--out", "out.pdf", "--engine", "local", "--json"];
      const { status, stdout, stderr } = druck("render", ...args);
      expect(JSON.parse(stdout)).toMatchObject({ status: "ok" });
      expect(status).toBe(0);
      for (const line of [...ON_LOAD, "log on render"]) expect(stderr).toContain(line);
    },
    CLI_BUDGET,
  );

  it("writes to stderr also without --json", { timeout: CLI_BUDGET }, () => {
    const { stdout, stderr } = druck("lint", "--in", "plain.md");
    for (const line of ON_LOAD) {
      expect(stderr).toContain(line);
      expect(stdout).not.toContain(line);
    }
  });
});
