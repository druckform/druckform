import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newTemplate } from "../../src/commands/scaffold.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
let userDir: string;

beforeEach(() => {
  userDir = fs.mkdtempSync(path.join(os.tmpdir(), "df-rules-"));
});

afterEach(() => {
  fs.rmSync(userDir, { recursive: true, force: true });
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
});

function write(rel: string, content: string): void {
  const file = path.join(userDir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function resolve(name: string): ReturnType<typeof resolveTemplate> {
  return resolveTemplate(name, loadAllTemplates(BUNDLED, userDir));
}

describe("every template extends base", () => {
  it("rejects a template without extends", async () => {
    write("no-extends/template.yaml", "name: no-extends\ncomponents: {}\n");
    await expect(resolve("no-extends")).rejects.toThrow(/Template 'no-extends' must extend 'base'/);
  });

  it("rejects a template whose chain does not reach base", async () => {
    write("no-extends/template.yaml", "name: no-extends\ncomponents: {}\n");
    write("child/template.yaml", "name: child\nextends: no-extends\ncomponents: {}\n");
    await expect(resolve("child")).rejects.toThrow(/must extend 'base'/);
  });

  it("still lists a template that breaks the rule", () => {
    write("no-extends/template.yaml", "name: no-extends\ncomponents: {}\n");
    expect(loadAllTemplates(BUNDLED, userDir).has("no-extends")).toBe(true);
  });

  it("accepts an indirect extends of base", async () => {
    write("mid/template.yaml", "name: mid\nextends: base\ncomponents: {}\n");
    write("leaf/template.yaml", "name: leaf\nextends: mid\ncomponents: {}\n");
    const t = await resolve("leaf");
    expect(t.extendsChain).toEqual(["base", "mid", "leaf"]);
  });
});

describe("base components cannot be removed", () => {
  it("rejects removing a component of base", async () => {
    write("t/template.yaml", "name: t\nextends: base\ncomponents:\n  callout: null\n");
    await expect(resolve("t")).rejects.toThrow(
      /Template 't' cannot remove 'callout': it is a component of 'base'/,
    );
  });

  it("rejects removing an alias of base", async () => {
    write("t/template.yaml", "name: t\nextends: base\ncomponents:\n  note: null\n");
    await expect(resolve("t")).rejects.toThrow(/cannot remove 'note': it is a component of 'base'/);
  });

  it("rejects removing a base component that a middle template restyled", async () => {
    write(
      "mid/template.yaml",
      "name: mid\nextends: base\ncomponents:\n  infobox:\n    extends: base.infobox\n    defaults:\n      accent: warning\n",
    );
    write("leaf/template.yaml", "name: leaf\nextends: mid\ncomponents:\n  infobox: null\n");
    await expect(resolve("leaf")).rejects.toThrow(/cannot remove 'infobox'/);
  });

  it("allows removing a component a parent template added", async () => {
    write(
      "parent/template.yaml",
      "name: parent\nextends: base\ncomponents:\n  promo:\n    source: components/promo.component.yaml\n",
    );
    write(
      "parent/components/promo.component.yaml",
      "name: promo\nform: leaf\nparams: {}\nemits: |\n  PROMO\n",
    );
    write("child/template.yaml", "name: child\nextends: parent\ncomponents:\n  promo: null\n");
    expect((await resolve("parent")).components.promo).toBeDefined();
    expect((await resolve("child")).components.promo).toBeUndefined();
  });
});

describe("the frontmatter key 'use' is reserved", () => {
  const message =
    "Template 't' declares the frontmatter field 'use', but druckform reads the kits of a document from that key. Rename the field.";

  it.each(["t", "child"])("rejects %s when the chain declares the field", async (name) => {
    write("t/template.yaml", "name: t\nextends: base\nfrontmatter: { use: { type: string } }\n");
    write("child/template.yaml", "name: child\nextends: t\n");
    await expect(resolve(name)).rejects.toThrow(message);
    await expect(resolve("report")).resolves.toBeDefined();
  });

  it("explains it before it looks for a kit of that name", async () => {
    write("t/template.yaml", "name: t\nextends: base\nfrontmatter: { use: { type: string } }\n");
    await expect(
      resolveTemplate("t", loadAllTemplates(BUNDLED, userDir), { use: [{ kit: "internal" }] }),
    ).rejects.toThrow(message);
  });
});

describe("user templates cannot be named base", () => {
  it("rejects a user template named base", () => {
    write("base/template.yaml", "name: base\ncomponents: {}\n");
    expect(() => loadAllTemplates(BUNDLED, userDir)).toThrow(
      /'base' is the built-in template.*choose another name/,
    );
  });
});

describe("druck new template", () => {
  it("writes extends: base by default", () => {
    fs.writeFileSync(path.join(userDir, "druckform.yaml"), "");
    const { file } = newTemplate({ name: "x", cwd: userDir });
    expect(fs.readFileSync(file, "utf8")).toContain("extends: base");
  });
});
