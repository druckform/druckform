import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkKit, DRUCKFORM_VERSION, KitCheckError } from "../../src/kit/install/check.js";

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kit-check-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const [major, minor] = DRUCKFORM_VERSION.split(".");
const CURRENT = `${major}.${minor}`;

function makeKit(name = "acme-kit", versions: string[] | undefined = [CURRENT]): string {
  const dir = path.join(tmp, "kit");
  fs.mkdirSync(path.join(dir, "components"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name, version: "1.0.0", ...(versions ? { druckform: { versions } } : {}) }),
  );
  fs.writeFileSync(
    path.join(dir, "components", "note.yaml"),
    "name: note\ndescription: d\nprops: {}\nrender: { latex: x }\n",
  );
  return dir;
}

function addCode(dir: string): void {
  fs.writeFileSync(
    path.join(dir, "components", "pad.ts"),
    'import pad from "left-pad";\nexport default { meta: { name: "pad" }, pad };\n',
  );
}

describe("checkKit", () => {
  it("passes a declarative kit", async () => {
    const dir = makeKit();
    const r = await checkKit(dir, "acme-kit");
    expect(r).toMatchObject({ name: "acme-kit", version: "1.0.0", hasCode: false, warnings: [] });
  });

  it("names both names on a mismatch", async () => {
    const dir = makeKit("other-kit");
    await expect(checkKit(dir, "acme-kit")).rejects.toThrow(
      `Kit 'acme-kit' is listed, but ${dir} contains 'other-kit'.`,
    );
  });

  it("rejects a kit for other versions", async () => {
    const dir = makeKit("acme-kit", ["0.1"]);
    await expect(checkKit(dir, undefined)).rejects.toThrow(KitCheckError);
  });

  it("reports a library that is not in the kit", async () => {
    const dir = makeKit();
    addCode(dir);
    await expect(checkKit(dir, "acme-kit")).rejects.toThrow(
      `Kit 'acme-kit': components/pad.ts imports 'left-pad', which is not in the kit. Add it to "dependencies" and "bundleDependencies" in the kit's package.json, then pack or publish the kit again.`,
    );
  });

  it("passes when the library is in the kit, and reports code", async () => {
    const dir = makeKit();
    addCode(dir);
    const lib = path.join(dir, "node_modules", "left-pad");
    fs.mkdirSync(lib, { recursive: true });
    fs.writeFileSync(path.join(lib, "package.json"), '{"name":"left-pad","main":"index.js"}');
    fs.writeFileSync(path.join(lib, "index.js"), "module.exports = (s) => s;\n");
    const r = await checkKit(dir, "acme-kit");
    expect(r.hasCode).toBe(true);
  });

  it("rejects a link pointing outside the kit", async () => {
    const dir = makeKit();
    fs.symlinkSync("/etc", path.join(dir, "x"));
    await expect(checkKit(dir, "acme-kit")).rejects.toThrow(/'x'/);
  });

  it("accepts a link inside the kit", async () => {
    const dir = makeKit();
    fs.symlinkSync("components", path.join(dir, "alias"));
    await expect(checkKit(dir, "acme-kit")).resolves.toBeDefined();
  });
});
