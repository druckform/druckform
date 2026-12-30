import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findKit, loadAllKits } from "../../src/kit/loader.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

const FIXTURE_KITS = path.resolve(import.meta.dirname, "../fixtures/kits");

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kits-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("kit permissions", () => {
  it("reads druckform.permissions from package.json", () => {
    writeFiles(root, {
      "k/package.json": JSON.stringify({
        name: "@x/p-kit",
        druckform: { permissions: { network: true } },
      }),
    });
    const kit = loadAllKits([root]).get("@x/p-kit");
    expect(kit?.permissions.network).toBe(true);
    expect(kit?.permissions.programs).toBe(false);
  });

  it("has none by default", () => {
    writeKit(root, "k", "@x/q-kit");
    expect(loadAllKits([root]).get("@x/q-kit")?.permissions).toMatchObject({ network: false });
  });

  it("names package.json on a bad value", () => {
    writeFiles(root, {
      "k/package.json": JSON.stringify({
        name: "@x/p-kit",
        druckform: { permissions: { network: "yes" } },
      }),
    });
    expect(() => loadAllKits([root])).toThrow(
      /package\.json.*'permissions\.network' must be true or false/,
    );
  });
});

describe("kit latex packages", () => {
  function kitWith(latex: unknown) {
    writeFiles(root, {
      "k/package.json": JSON.stringify({ name: "@x/l-kit", druckform: { latex } }),
    });
  }

  it("reads druckform.latex from package.json", () => {
    kitWith(["tikz", "pgfplots"]);
    expect(loadAllKits([root]).get("@x/l-kit")?.latex).toEqual(["tikz", "pgfplots"]);
  });

  it("is empty when not declared", () => {
    writeKit(root, "k", "@x/m-kit");
    expect(loadAllKits([root]).get("@x/m-kit")?.latex).toEqual([]);
  });

  it("rejects an entry that is not a package name", () => {
    kitWith(["tikz", "foo}\\input{x"]);
    expect(() => loadAllKits([root])).toThrow(
      "Kit '@x/l-kit', " +
        path.join(root, "k", "package.json") +
        ": 'druckform.latex' entry 'foo}\\input{x' is not a LaTeX package name (letters, digits and '-').",
    );
  });

  it("rejects a value that is not a list", () => {
    kitWith("tikz");
    expect(() => loadAllKits([root])).toThrow(
      /'druckform\.latex' must be a list of LaTeX package names\./,
    );
  });
});

describe("loadAllKits", () => {
  it("reads package.json, kit.yaml and the templates", () => {
    const kits = loadAllKits([FIXTURE_KITS]);
    expect([...kits.keys()].sort()).toEqual([
      "@fixture/alpha-kit",
      "@fixture/beta-kit",
      "@fixture/styled-kit",
    ]);
    const alpha = kits.get("@fixture/alpha-kit");
    expect(alpha).toMatchObject({
      name: "@fixture/alpha-kit",
      version: "1.2.3",
      dir: path.join(FIXTURE_KITS, "alpha-kit"),
      config: { tokens: { colors: { alphaMark: "#112233" } } },
    });
    expect(alpha?.description).toContain("Fixture");
    expect(alpha?.shortName).toBeUndefined();
    expect([...(alpha?.templates.keys() ?? [])].sort()).toEqual([
      "@fixture/alpha-kit",
      "@fixture/alpha-kit/letter",
    ]);
  });

  it("skips folders that do not exist, hidden folders and files", () => {
    writeFiles(root, { ".cache/x": "", "notes.txt": "" });
    expect(loadAllKits([path.join(root, "nope"), root]).size).toBe(0);
  });

  it("finds an official kit by its short name, others only by the full name", () => {
    writeKit(root, "demo", "@druckform/demo-kit");
    writeKit(root, "other", "@acme/other-kit");
    const kits = loadAllKits([root]);
    expect(findKit("demo", kits)?.name).toBe("@druckform/demo-kit");
    expect(findKit("@druckform/demo-kit", kits)?.shortName).toBe("demo");
    expect(findKit("@acme/other-kit", kits)?.name).toBe("@acme/other-kit");
    expect(findKit("other", kits)).toBeUndefined();
  });

  it("keeps a short name for the official kit, also when a package has that name", () => {
    writeKit(root, "a", "demo");
    writeKit(root, "b", "@druckform/demo-kit");
    const kits = loadAllKits([root]);
    expect(findKit("demo", kits)?.name).toBe("@druckform/demo-kit");
    kits.delete("@druckform/demo-kit");
    expect(findKit("demo", kits)?.name).toBe("demo");
  });

  it("names the folder when package.json or its name is missing or broken", () => {
    writeFiles(root, { "plain/kit.yaml": "" });
    expect(() => loadAllKits([root])).toThrow(/plain.*package\.json/);
    writeFiles(root, { "plain/package.json": "{}" });
    expect(() => loadAllKits([root])).toThrow(/plain.*'name'/);
    writeFiles(root, { "plain/package.json": "{" });
    expect(() => loadAllKits([root])).toThrow(/plain.*not valid JSON/);
  });

  it("rejects two folders with the same kit name", () => {
    writeKit(root, "one", "@x/kit");
    writeKit(root, "two", "@x/kit");
    expect(() => loadAllKits([root])).toThrow(/@x\/kit.*one.*two/);
  });

  it.each([
    ["style: {}", "style"],
    ["overrides: {}", "overrides"],
    ["tokens: { page: { size: a4 } }", "tokens.page"],
    ["tokens: { fonts: { main: Arial } }", "tokens.fonts"],
    ["tokens: { colors: { mark: red } }", "tokens.colors.mark"],
    ["tokens: { colors: [a] }", "tokens.colors"],
    ["tokens: { spacing: { gap: 3 } }", "tokens.spacing.gap"],
    ["frontmatter: { client: }", "frontmatter.client"],
    ["frontmatter: { use: { type: string } }", "frontmatter.use"],
    ["components: { a: { defaults: { x: y } } }", "components.a"],
    ["components: { a: }", "components.a"],
    ["components: { a: { source: a.ts, exmaple: x } }", "components.a.exmaple"],
    ["- a", "kit.yaml"],
    ["a: [", "kit.yaml"],
  ])("rejects kit.yaml with %s, naming the kit and the key", (yaml, key) => {
    writeKit(root, "k", "@x/kit", { "kit.yaml": yaml });
    expect(() => loadAllKits([root])).toThrow("@x/kit");
    expect(() => loadAllKits([root])).toThrow(key);
  });

  it.each(["document", "block:table", "include", "raw"])(
    "rejects the component %s in kit.yaml and in components/",
    (name) => {
      writeKit(root, "k", "@x/kit", {
        "kit.yaml": `components: { "${name}": { source: x.component.yaml } }`,
      });
      expect(() => loadAllKits([root])).toThrow(new RegExp(`@x/kit.*'${name}'`));
      fs.rmSync(path.join(root, "k/kit.yaml"));
      writeFiles(root, { "k/components/x.component.yaml": componentYaml(name) });
      expect(() => loadAllKits([root])).toThrow(new RegExp(`@x/kit.*'${name}'`));
    },
  );

  it("names the kit and the file when a component file is not valid YAML", () => {
    writeKit(root, "k", "@x/kit", { "components/x.component.yaml": "name: [" });
    expect(() => loadAllKits([root])).toThrow(/Kit '@x\/kit'.*x\.component\.yaml.*not valid YAML/);
  });

  it("has no bare-name template when several exist and none is called default", () => {
    writeKit(root, "k", "@x/kit", {
      "templates/a/template.yaml": "name: a\nextends: base\n",
      "templates/b/template.yaml": "name: b\nextends: base\n",
    });
    const templates = loadAllKits([root]).get("@x/kit")?.templates;
    expect([...(templates?.keys() ?? [])].sort()).toEqual(["@x/kit/a", "@x/kit/b"]);
  });

  it("applies the rules for user templates to kit templates", () => {
    writeKit(root, "k", "@x/kit", {
      "templates/a/template.yaml":
        'name: a\nextends: base\ncomponents: { "block:nope": { source: x.ts } }\n',
    });
    expect(() => loadAllKits([root])).toThrow(/@x\/kit.*block:nope/);
  });
});

describe("loadCatalog", () => {
  it("lists kit templates under the address a document uses", () => {
    const { templates, kits } = loadCatalog({ kitDirs: [FIXTURE_KITS] });
    expect(kits.has("@fixture/beta-kit")).toBe(true);
    expect(templates.has("base")).toBe(true);
    for (const address of [
      "@fixture/alpha-kit",
      "@fixture/alpha-kit/letter",
      "@fixture/styled-kit",
    ]) {
      expect(templates.get(address)?.config.name).toBe(address);
      expect(templates.get(address)?.origin).toBe("kit");
    }
  });

  it("reads user templates from the option, else from DRUCKFORM_TEMPLATES_DIR", () => {
    writeFiles(root, { "mine/template.yaml": "name: mine\nextends: base\n" });
    expect(loadCatalog({ userTemplatesDir: root }).templates.get("mine")?.origin).toBe("user");
    const before = process.env.DRUCKFORM_TEMPLATES_DIR;
    process.env.DRUCKFORM_TEMPLATES_DIR = root;
    try {
      expect(loadCatalog().templates.has("mine")).toBe(true);
    } finally {
      if (before === undefined) Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
      else process.env.DRUCKFORM_TEMPLATES_DIR = before;
    }
  });

  it("rejects a kit template whose address is already a template", () => {
    writeKit(root, "k", "report", { "templates/a/template.yaml": "name: a\nextends: base\n" });
    expect(() => loadCatalog({ kitDirs: [root] })).toThrow(/Kit 'report'.*template 'report'/);
  });
});
