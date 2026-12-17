import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
let userDir: string | null = null;

afterEach(() => {
  if (userDir) fs.rmSync(userDir, { recursive: true, force: true });
  userDir = null;
});

function writeUserTemplate(yaml: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "df-tomb-"));
  const tdir = path.join(dir, "mytpl");
  fs.mkdirSync(tdir);
  fs.writeFileSync(path.join(tdir, "template.yaml"), yaml, "utf8");
  return dir;
}

function write(rel: string, content: string): void {
  const file = path.join(userDir as string, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}

describe("component tombstone (null removes an inherited component)", () => {
  it("removes an inherited component set to null", async () => {
    userDir = writeUserTemplate("name: mytpl\nextends: base\ncomponents: {}\n");
    write(
      "parent/template.yaml",
      "name: parent\nextends: base\ncomponents:\n  promo:\n    source: components/promo.component.yaml\n",
    );
    write(
      "parent/components/promo.component.yaml",
      "name: promo\nform: leaf\nparams: {}\nemits: |\n  PROMO\n",
    );
    write("mytpl/template.yaml", "name: mytpl\nextends: parent\ncomponents:\n  promo: null\n");
    const resolved = await resolveTemplate("mytpl", loadAllTemplates(BUNDLED, userDir));
    expect(resolved.components.promo).toBeUndefined();
    // sibling built-ins remain
    expect(resolved.components["block:table"]).toBeDefined();
    expect(resolved.components.infobox).toBeDefined();
  });

  it("rejects nulling a built-in block: component at load time", () => {
    const dir = writeUserTemplate(
      'name: mytpl\nextends: base\ncomponents:\n  "block:table": null\n',
    );
    userDir = dir;
    expect(() => loadAllTemplates(BUNDLED, dir)).toThrow(/cannot remove built-in block component/);
  });

  it("still inherits unmentioned components as-is", async () => {
    userDir = writeUserTemplate("name: mytpl\nextends: base\ncomponents: {}\n");
    const resolved = await resolveTemplate("mytpl", loadAllTemplates(BUNDLED, userDir));
    expect(resolved.components.infobox).toBeDefined();
  });
});
