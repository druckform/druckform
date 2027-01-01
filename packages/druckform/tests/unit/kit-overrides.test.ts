import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KitUse } from "../../src/kit/use.js";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

const nodeMajor = Number(process.versions.node.split(".")[0]);
/** For tests with `@fixture/beta-kit`: a kit's code needs Node 26 (on older Node it is refused). */
const itKitCode = it.runIf(nodeMajor >= 26);

const FIXTURE_KITS = path.resolve(import.meta.dirname, "../fixtures/kits");
const ALPHA: KitUse = { kit: "@fixture/alpha-kit" };
const BETA: KitUse = { kit: "@fixture/beta-kit" };
const X: KitUse = { kit: "@x/kit" };

let root: string;
let kitsDir: string;
let templatesDir: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kit-overrides-"));
  kitsDir = path.join(root, "kits");
  templatesDir = path.join(root, "templates");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function resolve(template: string, use: KitUse[] = []): Promise<ResolvedTemplate> {
  const { templates, kits } = loadCatalog({
    userTemplatesDir: templatesDir,
    kitDirs: [FIXTURE_KITS, kitsDir],
  });
  return resolveTemplate(template, templates, { kits, use });
}

/** Writes a user template with `overrides` for one kit. */
function writeOverrides(
  kit: string,
  overrides: string,
  files: Record<string, string> = {},
  { name = "mine", parent = "base", yaml = "" } = {},
): void {
  writeFiles(path.join(templatesDir, name), {
    "template.yaml": `name: ${name}\nextends: ${parent}\noverrides:\n  "${kit}": ${overrides}\n${yaml}`,
    ...files,
  });
}

/** A redrawn finding; `ref` is what its file declares. */
function findingYaml(macro: string, ref = "finding"): string {
  return (
    `name: finding\ndescription: ${macro}\nref: ${ref}\n` +
    "params: { id: { type: string, required: true }, title: { type: string, required: true } }\n" +
    `slots: { children: true }\nemits: '\\${macro}{{{title}}}\\label{{{label}}}'\n`
  );
}

const inTemplate = (file: string, name = "mine") => path.join(templatesDir, name, file);

function compose(template: ResolvedTemplate, markdown: string): string {
  const style = template.style as StyleConfig;
  return composeDocument(parseMarkdownString(markdown), template, style, new Map(), root).tex;
}

const SOURCE = "{ finding: { source: components/finding.yaml } }";
const FILE = { "components/finding.yaml": findingYaml("mineFinding") };

describe("overrides with a source", () => {
  it("redraws the kit's component, which stays the kit's", async () => {
    writeOverrides(ALPHA.kit, SOURCE, FILE);
    const { components, refTypes } = await resolve("mine", [ALPHA]);
    expect(components.finding).toMatchObject({
      kit: ALPHA.kit,
      refType: "finding",
      sourcePath: inTemplate("components/finding.yaml"),
      templateDir: path.join(templatesDir, "mine"),
    });
    expect(components.finding?.replaces?.meta.description).toBe("Fixture: alpha's finding.");
    expect(refTypes).toEqual(["fig", "finding", "section", "tab"]);
    expect(components.impact?.replaces).toBeUndefined();
  });

  itKitCode("works with any prefix", async () => {
    writeOverrides(BETA.kit, SOURCE, FILE);
    const resolved = await resolve("mine", [ALPHA, { ...BETA, prefix: "p" }]);
    expect(resolved.components["p-finding"]).toMatchObject({
      kit: BETA.kit,
      refType: "p-finding",
      sourcePath: inTemplate("components/finding.yaml"),
    });
    expect(resolved.components.finding?.sourcePath).toContain("alpha-kit");
    const tex = compose(
      resolved,
      ':::p-finding{id="F" title="T"}\nx\n:::\n\n:ref[F]{kind=p-finding}',
    );
    expect(tex).toContain("\\mineFinding{T}\\label{p-finding:F}");
    expect(tex).toContain("\\ref{p-finding:F}");
  });

  itKitCode.each(["bug", undefined])(
    "keeps the kit's reference type when the file says %s",
    async (r) => {
      const file = r ? findingYaml("mineFinding", r) : componentYaml("finding");
      writeOverrides(BETA.kit, SOURCE, { "components/finding.yaml": file });
      const { components, refTypes } = await resolve("mine", [{ ...BETA, prefix: "p" }]);
      expect(components["p-finding"]?.refType).toBe("p-finding");
      expect(components["p-issue"]?.refType).toBe("p-finding");
      expect(refTypes).toEqual(["fig", "p-finding", "section", "tab"]);
    },
  );

  it("has no effect while the kit is inactive", async () => {
    writeOverrides(ALPHA.kit, "{ finding: { source: components/finding.component.yaml } }", {
      "components/finding.component.yaml": findingYaml("mineFinding"),
    });
    const resolved = await resolve("mine");
    expect(resolved.components.finding).toBeUndefined();
    expect(Object.keys(resolved.components)).toEqual(
      Object.keys((await resolve("base")).components),
    );
  });

  it("has no effect while the kit is not available", async () => {
    writeOverrides("@x/gone-kit", SOURCE, FILE);
    expect((await resolve("mine", [ALPHA])).components.finding?.sourcePath).toContain("alpha-kit");
  });

  it("keeps the kit's defaults and puts the override's on top", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "kit.yaml":
        "components: { finding: { source: f.yaml, defaults: { id: kit, title: kit }, example: E } }",
      "f.yaml": findingYaml("kitFinding"),
    });
    writeOverrides(
      "@x/kit",
      "{ finding: { source: components/finding.yaml, defaults: { title: mine }, description: D } }",
      FILE,
    );
    expect((await resolve("mine", [X])).components.finding).toMatchObject({
      sourcePath: inTemplate("components/finding.yaml"),
      defaults: { id: "kit", title: "mine" },
      description: "D",
      example: "E",
    });
  });

  it("finds an official kit by its short name", async () => {
    writeKit(kitsDir, "demo", "@druckform/demo-kit", {
      "components/finding.component.yaml": findingYaml("demoFinding"),
    });
    writeOverrides("demo", SOURCE, FILE);
    const { components } = await resolve("mine", [{ kit: "@druckform/demo-kit" }]);
    expect(components.finding?.sourcePath).toBe(inTemplate("components/finding.yaml"));
  });
});

describe("{{label}} in an override", () => {
  const noRef = (yaml: string) => yaml.replace("ref: finding\n", "");
  const BLOCK = ':::finding{id="F 1" title="T"}\nx\n:::';

  it("uses the kit's reference type when the file declares none", async () => {
    writeOverrides(ALPHA.kit, SOURCE, {
      "components/finding.yaml": noRef(findingYaml("mineFinding")),
    });
    expect(compose(await resolve("mine", [ALPHA]), BLOCK)).toContain("\\label{finding:F-1}");
    const prefixed = await resolve("mine", [{ ...ALPHA, prefix: "p" }]);
    expect(compose(prefixed, BLOCK.replace("finding", "p-finding"))).toContain(
      "\\label{p-finding:F-1}",
    );
  });

  it.each([
    ["no ref", noRef(findingYaml("mineFinding"))],
    ["its own ref", findingYaml("mineFinding")],
  ])("is an error when the kit's component has no type and the file has %s", async (_c, file) => {
    writeKit(kitsDir, "x", "@x/kit", {
      "components/finding.component.yaml": componentYaml("finding"),
    });
    writeOverrides("@x/kit", SOURCE, { "components/finding.yaml": file });
    const resolved = await resolve("mine", [X]);
    expect(() => compose(resolved, BLOCK)).toThrow(
      /'finding'.*the original component of kit '@x\/kit' has no reference type/,
    );
  });

  it("is empty without an id, and never printed as written", async () => {
    const optional = noRef(findingYaml("mineFinding")).replace(
      "id: { type: string, required: true }",
      "id: { type: string }",
    );
    writeOverrides(ALPHA.kit, SOURCE, { "components/finding.yaml": optional });
    const tex = compose(await resolve("mine", [ALPHA]), ':::finding{title="T"}\nx\n:::');
    expect(tex).toContain("\\mineFinding{T}\\label{}");
  });

  it("is the component's own param when it declares one named label", async () => {
    writeFiles(path.join(templatesDir, "mine"), {
      "template.yaml": "name: mine\nextends: base\n",
      "components/tag.component.yaml":
        "name: tag\ndescription: d\nparams: { label: { type: string } }\nform: leaf\nemits: 'TAG({{label}})'\n",
    });
    const resolved = await resolve("mine");
    expect(compose(resolved, "::tag{label=a}")).toContain("TAG(a)");
    expect(compose(resolved, "::tag")).toContain("TAG()");
  });

  it("is an error in a component without a reference type", async () => {
    writeFiles(path.join(templatesDir, "mine"), {
      "template.yaml": "name: mine\nextends: base\n",
      "components/finding.component.yaml": noRef(findingYaml("mineFinding")),
    });
    const resolved = await resolve("mine");
    expect(() => compose(resolved, BLOCK)).toThrow(/'finding'.*does not declare a reference type/);
  });
});

describe("overrides with defaults only", () => {
  itKitCode("keeps the kit's file", async () => {
    writeOverrides(BETA.kit, "{ finding: { defaults: { title: Mine } } }");
    const { components } = await resolve("mine", [{ ...BETA, prefix: "p" }]);
    expect(components["p-finding"]).toMatchObject({
      kit: BETA.kit,
      refType: "p-finding",
      sourcePath: path.join(FIXTURE_KITS, "beta-kit/components/finding.ts"),
      templateDir: path.join(FIXTURE_KITS, "beta-kit"),
      defaults: { title: "Mine" },
    });
    expect(components["p-finding"]?.replaces).toBeUndefined();
  });

  itKitCode("keeps an alias of the kit an alias", async () => {
    writeOverrides(
      BETA.kit,
      "{ issue: { defaults: { title: Mine } }, finding: { source: components/finding.yaml } }",
      FILE,
    );
    const { components } = await resolve("mine", [BETA]);
    expect(components.issue).toMatchObject({
      defaults: { title: "Mine" },
      sourcePath: inTemplate("components/finding.yaml"),
    });
  });
});

describe("overrides and aliases", () => {
  itKitCode("aliases of the kit and of the template follow the override", async () => {
    writeOverrides(BETA.kit, SOURCE, FILE, { yaml: "components: { key: { extends: p-finding } }" });
    const { components } = await resolve("mine", [{ ...BETA, prefix: "p" }]);
    for (const name of ["p-issue", "key"]) {
      expect(components[name]).toMatchObject({
        sourcePath: inTemplate("components/finding.yaml"),
        refType: "p-finding",
      });
      expect(components[name]?.replaces).toBeUndefined();
    }
    expect(components["p-issue"]?.defaults).toEqual({ title: "Issue" });
  });

  itKitCode("an override of an alias changes only that alias", async () => {
    writeOverrides(BETA.kit, "{ issue: { source: components/finding.yaml } }", FILE);
    const { components } = await resolve("mine", [{ ...BETA, prefix: "p" }]);
    expect(components["p-issue"]).toMatchObject({
      kit: BETA.kit,
      refType: "p-finding",
      sourcePath: inTemplate("components/finding.yaml"),
      defaults: { title: "Issue" },
    });
    expect(components["p-issue"]?.replaces?.meta.description).toBe("Fixture: beta's finding.");
    expect(components["p-finding"]?.sourcePath).toContain("beta-kit");
  });

  it("a kit's alias of ref still names the kit's type, whatever the override's file says", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "kit.yaml": "components: { fref: { extends: base.ref }, gref: { extends: base.ref } }",
      "components/finding.component.yaml": findingYaml("kitFinding"),
    });
    writeOverrides(
      "@x/kit",
      "{ finding: { source: f.yaml }, fref: { defaults: { kind: finding } }, " +
        "gref: { source: r.yaml, defaults: { kind: finding } } }",
      { "f.yaml": componentYaml("finding"), "r.yaml": componentYaml("ref") },
    );
    const { components } = await resolve("mine", [{ ...X, prefix: "p" }]);
    expect(components["p-fref"]?.defaults.kind).toBe("p-finding");
    expect(components["p-gref"]?.defaults.kind).toBe("p-finding");
  });
});

describe("overrides in a chain of templates", () => {
  beforeEach(() => writeOverrides(BETA.kit, SOURCE, FILE));

  itKitCode("a child inherits its parent's override", async () => {
    writeFiles(path.join(templatesDir, "child"), {
      "template.yaml": "name: child\nextends: mine\n",
    });
    const { components } = await resolve("child", [BETA]);
    expect(components.finding?.sourcePath).toBe(inTemplate("components/finding.yaml"));
  });

  itKitCode("the later source wins and replaces the kit's definition", async () => {
    writeOverrides(
      BETA.kit,
      SOURCE,
      { "components/finding.yaml": findingYaml("childFinding") },
      { name: "child", parent: "mine" },
    );
    const { components } = await resolve("child", [BETA]);
    expect(components.finding?.sourcePath).toBe(inTemplate("components/finding.yaml", "child"));
    expect(components.finding?.replaces?.meta.description).toBe("Fixture: beta's finding.");
  });

  itKitCode("later defaults refine the parent's override", async () => {
    writeOverrides(
      BETA.kit,
      "{ finding: { defaults: { title: C } } }",
      {},
      {
        name: "child",
        parent: "mine",
      },
    );
    const { components } = await resolve("child", [BETA]);
    expect(components.finding).toMatchObject({
      sourcePath: inTemplate("components/finding.yaml"),
      defaults: { title: "C" },
    });
    expect(components.finding?.replaces?.meta.description).toBe("Fixture: beta's finding.");
  });
});

describe("invalid overrides", () => {
  it("names a component the kit lacks, and the ones it has without prefix", async () => {
    writeOverrides(ALPHA.kit, "{ nope: { source: n.yaml } }");
    await expect(resolve("mine", [{ ...ALPHA, prefix: "p" }])).rejects.toThrow(
      /'mine'.*@fixture\/alpha-kit has no component 'nope'.*'finding', 'impact', 'heads-up'/,
    );
  });

  it("does not accept a component of base or of another kit", async () => {
    writeKit(kitsDir, "x", "@x/kit", { "components/a.component.yaml": componentYaml("a") });
    for (const name of ["callout", "a"]) {
      writeOverrides(ALPHA.kit, `{ ${name}: { source: n.yaml } }`);
      await expect(resolve("mine", [ALPHA, X])).rejects.toThrow(
        new RegExp(`@fixture/alpha-kit has no component '${name}'`),
      );
    }
  });

  it.each([
    ["null", "null"],
    ["{}", "'source'"],
    ["{ extends: impact }", "'extends'"],
    ["{ source: f.yaml, extends: impact }", "'extends'"],
    ["{ sauce: f.yaml }", "'sauce'"],
    ["{ source: }", "'source'"],
    ["{ defaults: warn }", "'defaults'"],
    ["f.yaml", "map"],
  ])("rejects the entry %s, with and without the kit", async (entry, detail) => {
    writeOverrides(ALPHA.kit, `{ finding: ${entry} }`);
    for (const use of [[], [ALPHA]]) {
      const error = (await resolve("mine", use).catch((e: Error) => e)) as Error;
      expect(error.message).toMatch(/Template 'mine'.*@fixture\/alpha-kit.*'finding'/);
      expect(error.message).toContain(detail);
    }
  });

  it("rejects overrides that are not maps", async () => {
    writeOverrides(ALPHA.kit, "[finding]");
    await expect(resolve("mine")).rejects.toThrow(/Template 'mine'.*@fixture\/alpha-kit.*map/);
    writeFiles(path.join(templatesDir, "mine"), {
      "template.yaml": "name: mine\nextends: base\noverrides: finding\n",
    });
    await expect(resolve("mine")).rejects.toThrow(/Template 'mine'.*'overrides' must be a map/);
  });
});

describe("one kit under two names", () => {
  beforeEach(() =>
    writeKit(kitsDir, "demo", "@druckform/demo-kit", {
      "components/finding.component.yaml": findingYaml("demoFinding"),
    }),
  );
  const DEMO: KitUse = { kit: "demo" };

  it.each([[[]], [[DEMO]]])("is an error within one template", async (use) => {
    writeOverrides("demo", SOURCE, FILE, {
      yaml: '  "@druckform/demo-kit": { finding: { defaults: { title: T } } }\n',
    });
    await expect(resolve("mine", use)).rejects.toThrow(
      /Template 'mine'.*'demo' and '@druckform\/demo-kit'.*same kit/,
    );
  });

  it("works across a chain", async () => {
    writeOverrides("demo", SOURCE, FILE);
    const opts = { name: "child", parent: "mine" };
    writeOverrides("@druckform/demo-kit", "{ finding: { defaults: { title: T } } }", {}, opts);
    expect((await resolve("child", [DEMO])).components.finding).toMatchObject({
      sourcePath: inTemplate("components/finding.yaml"),
      defaults: { title: "T" },
    });
  });
});

describe("replacedAliasDefaults", () => {
  itKitCode("holds what the replaced alias sets, not what the override adds", async () => {
    writeOverrides(
      BETA.kit,
      "{ issue: { source: components/finding.yaml, defaults: { id: X } }, finding: { source: components/finding.yaml, defaults: { id: X } } }",
      FILE,
    );
    const { components } = await resolve("mine", [BETA]);
    expect(components.issue?.replacedAliasDefaults).toEqual({ title: "Issue" });
    expect(components.finding?.replacedAliasDefaults).toBeUndefined();
  });

  it("is set for an alias of base, also when its target is redrawn before it", async () => {
    for (const order of [
      ["note", "callout"],
      ["callout", "note"],
    ]) {
      writeFiles(path.join(templatesDir, "mine"), {
        "template.yaml": `name: mine\nextends: base\ncomponents:\n${order
          .map((n) => `  ${n}: { source: ${n}.yaml }\n`)
          .join("")}`,
        "note.yaml": componentYaml("note"),
        "callout.yaml": componentYaml("callout"),
      });
      const { components } = await resolve("mine");
      expect(components.note?.replacedAliasDefaults).toEqual({ variant: "info" });
      expect(components.note?.replaces?.meta.description).toMatch(/^Variant-styled/);
      expect(components.callout?.replacedAliasDefaults).toBeUndefined();
    }
  });
});
