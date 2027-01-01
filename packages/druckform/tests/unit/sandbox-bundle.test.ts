import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BundleError, bundleRestricted } from "../../src/sandbox/bundle.js";

let root: string;
let limit: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "bundle-")));
  limit = path.join(root, "limit");
  fs.mkdirSync(path.join(limit, "components"), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (rel: string, body: string) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
  return p;
};

describe("bundleRestricted", () => {
  it("inlines zod, @druckform/core and siblings, keeps node built-ins external", async () => {
    write("limit/components/util.ts", "export const x = 1;");
    const src = write(
      "limit/components/c.ts",
      `import { z } from "zod";
import { escapeTeX } from "@druckform/core";
import fs from "node:fs";
import { x } from "./util.ts";
export const schema = z.object({});
export const used = [escapeTeX, fs, x];`,
    );
    const code = await bundleRestricted(src, limit);
    expect(code).not.toMatch(/from\s*["']zod/);
    expect(code).not.toMatch(/from\s*["']@druckform\/core/);
    expect(code).toMatch(/from\s*["']node:fs["']/);
    expect(
      fs.readdirSync(path.join(limit, "components")).filter((f) => f.startsWith(".druckform-tmp-")),
    ).toEqual([]);
  });

  it("rejects an import leaving the limit", async () => {
    write("outside.ts", "export const o = 1;");
    const src = write(
      "limit/components/c.ts",
      `import { o } from "../../outside.ts"; export const u = o;`,
    );
    const err = await bundleRestricted(src, limit).catch((e) => e);
    expect(err).toBeInstanceOf(BundleError);
    expect(err.message).toContain("../../outside.ts");
    expect(err.message).toContain(limit);
  });

  it("rejects a symlink leaving the limit", async () => {
    const target = write("outside.ts", "export const o = 1;");
    fs.symlinkSync(target, path.join(limit, "components", "link.ts"));
    const src = write(
      "limit/components/c.ts",
      `import { o } from "./link.ts"; export const u = o;`,
    );
    await expect(bundleRestricted(src, limit)).rejects.toBeInstanceOf(BundleError);
  });

  it("bundles a bare package from the limit, rejects one only above it", async () => {
    write("limit/node_modules/left-pad/package.json", '{"name":"left-pad","main":"index.js"}');
    write("limit/node_modules/left-pad/index.js", "module.exports = (s) => s;");
    const src = write(
      "limit/components/c.ts",
      `import lp from "left-pad"; export const u = lp("a");`,
    );
    expect(await bundleRestricted(src, limit)).toContain("left-pad");

    fs.rmSync(path.join(limit, "node_modules"), { recursive: true });
    write("node_modules/left-pad/package.json", '{"name":"left-pad","main":"index.js"}');
    write("node_modules/left-pad/index.js", "module.exports = (s) => s;");
    const err = await bundleRestricted(src, limit).catch((e) => e);
    expect(err).toBeInstanceOf(BundleError);
    expect(err.message).toContain("left-pad");
  });

  it("rejects an entry file that is a symlink leaving the limit", async () => {
    const target = write("outside.ts", "export const o = 1;");
    const link = path.join(limit, "components", "entry.ts");
    fs.symlinkSync(target, link);
    const err = await bundleRestricted(link, limit).catch((e) => e);
    expect(err).toBeInstanceOf(BundleError);
    expect(err.message).toContain(limit);
  });

  it("rejects an entry file outside the limit", async () => {
    const src = write("outside.ts", "export const o = 1;");
    const err = await bundleRestricted(src, limit).catch((e) => e);
    expect(err).toBeInstanceOf(BundleError);
    expect(err.message).toContain(limit);
  });
});
