import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KitUse } from "../../src/kit/use.js";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { compileStyle } from "../../src/style/compiler.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

const nodeMajor = Number(process.versions.node.split(".")[0]);
/** For tests with `@fixture/beta-kit`: a kit's code needs Node 26 (on older Node it is refused). */
const itKitCode = it.runIf(nodeMajor >= 26);

const FIXTURE_KITS = path.resolve(import.meta.dirname, "../fixtures/kits");
const ALPHA: KitUse = { kit: "@fixture/alpha-kit" };
const BETA: KitUse = { kit: "@fixture/beta-kit" };
const BETA_B: KitUse = { ...BETA, prefix: "b" };

let root: string;
let kitsDir: string;
let templatesDir: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kit-resolve-"));
  kitsDir = path.join(root, "kits");
  templatesDir = path.join(root, "templates");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** Resolves against the bundled templates plus the temp and fixture kits and templates. */
function resolve(template: string, use: KitUse[] = []): Promise<ResolvedTemplate> {
  const { templates, kits } = loadCatalog({
    userTemplatesDir: templatesDir,
    kitDirs: [FIXTURE_KITS, kitsDir],
  });
  return resolveTemplate(template, templates, { kits, use });
}

/** Writes a user template `mine` that extends base. */
function writeTemplate(yaml: string, files: Record<string, string> = {}): void {
  writeFiles(path.join(templatesDir, "mine"), {
    "template.yaml": `name: mine\nextends: base\n${yaml}`,
    ...files,
  });
}

function compose(template: ResolvedTemplate, markdown: string): string {
  const style = template.style as StyleConfig;
  return composeDocument(parseMarkdownString(markdown), template, style, new Map(), root).tex;
}

const X: KitUse = { kit: "@x/kit" };
const Y: KitUse = { kit: "@y/kit" };

describe("resolveTemplate with kits", () => {
  it.each(["base", "report"])("adds a kit's components and tokens to %s", async (name) => {
    const resolved = await resolve(name, [ALPHA]);
    expect(resolved.components.finding).toMatchObject({
      kit: "@fixture/alpha-kit",
      refType: "finding",
      templateDir: path.join(FIXTURE_KITS, "alpha-kit"),
    });
    expect(resolved.components["heads-up"]?.kit).toBe("@fixture/alpha-kit");
    expect(resolved.components.callout?.kit).toBeUndefined();
    expect(resolved.style?.tokens.colors?.alphaMark).toBe("#112233");
    expect(resolved.style?.tokens.colors?.accent).toBeDefined();
    expect(resolved.kits).toEqual([{ name: "@fixture/alpha-kit" }]);
    expect(resolved.warnings).toEqual([]);
  });

  it.each(["base", "@fixture/alpha-kit"])("adds nothing to %s without use", async (name) => {
    const resolved = await resolve(name);
    expect(resolved.components.finding).toBeUndefined();
    expect(resolved.style?.tokens.colors).not.toHaveProperty("alphaMark");
    expect(resolved.kits).toEqual([]);
    expect(resolved.warnings).toEqual([]);
  });

  it("resolves a kit template that extends another one, with origin 'kit'", async () => {
    const resolved = await resolve("@fixture/alpha-kit/letter", [ALPHA]);
    expect(resolved.origin).toBe("kit");
    expect(resolved.extendsChain).toEqual([
      "base",
      "@fixture/alpha-kit",
      "@fixture/alpha-kit/letter",
    ]);
    expect(resolved.components.finding?.kit).toBe("@fixture/alpha-kit");
  });

  it("names a kit that is not available, and the ones that are", async () => {
    await expect(resolve("base", [{ kit: "@x/y" }])).rejects.toThrow(
      /Kit '@x\/y' is not available.*@fixture\/alpha-kit/,
    );
    const { templates } = loadCatalog();
    await expect(resolveTemplate("base", templates, { use: [ALPHA] })).rejects.toThrow(
      /Kit '@fixture\/alpha-kit' is not available/,
    );
  });

  it("treats a short name and its full name as the same kit", async () => {
    writeKit(kitsDir, "demo", "@druckform/demo-kit", {
      "components/a.component.yaml": componentYaml("a"),
    });
    const full = "@druckform/demo-kit";
    const resolved = await resolve("base", [{ kit: "demo" }, { kit: full }]);
    expect(resolved.kits).toEqual([{ name: full }]);
    await expect(resolve("base", [{ kit: "demo" }, { kit: full, prefix: "d" }])).rejects.toThrow(
      /@druckform\/demo-kit.*different prefixes/,
    );
  });

  it("registers a component declared with source in kit.yaml", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "kit.yaml":
        "components: { a: { source: parts/a.component.yaml, defaults: { k: v }, description: D } }",
      "parts/a.component.yaml": componentYaml("a"),
    });
    const { components } = await resolve("base", [{ ...X, prefix: "p" }]);
    expect(components["p-a"]).toMatchObject({
      kit: "@x/kit",
      sourcePath: path.join(kitsDir, "x/parts/a.component.yaml"),
      defaults: { k: "v" },
      description: "D",
    });
  });

  itKitCode("keeps the order base, kits in use order, template", async () => {
    writeTemplate("", { "components/own.component.yaml": componentYaml("own") });
    const names = Object.keys((await resolve("mine", [BETA_B, ALPHA])).components);
    const order = ["callout", "b-finding", "finding", "own"].map((n) => names.indexOf(n));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const baseNames = Object.keys((await resolve("base")).components);
    expect(names.slice(0, baseNames.length)).toEqual(baseNames);
  });
});

describe("clashes between kits", () => {
  it("names both kits, the components and the prefix syntax", async () => {
    const error = await resolve("base", [ALPHA, BETA]).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toContain("@fixture/alpha-kit");
    expect(message).toContain("'finding'");
    expect(message).toContain("'impact'");
    expect(message).toMatch(
      /use: \["@fixture\/alpha-kit", \{ kit: "@fixture\/beta-kit", prefix: \S+ \}\]/,
    );
  });

  itKitCode("a prefix separates names and reference types", async () => {
    const resolved = await resolve("base", [ALPHA, BETA_B]);
    expect(Object.keys(resolved.components)).toEqual(
      expect.arrayContaining(["finding", "b-finding", "b-impact", "b-issue"]),
    );
    expect(resolved.components.issue).toBeUndefined();
    expect(resolved.refTypes).toEqual(["b-finding", "fig", "finding", "section", "tab"]);
    expect(resolved.kits).toEqual([
      { name: "@fixture/alpha-kit" },
      { name: "@fixture/beta-kit", prefix: "b" },
    ]);
  });

  itKitCode("prefixed components nest, label and can be referenced", async () => {
    const tex = compose(
      await resolve("base", [ALPHA, BETA_B]),
      '::::b-finding{id="F-1" title="T"}\n:::b-impact\nLoss\n:::\n::::\n\n' +
        ':::finding{id="F-1" title="A"}\nx\n:::\n\nSee :ref[F-1]{kind=b-finding}.',
    );
    expect(tex).toContain("\\betaFinding{T}\\label{b-finding:F-1}");
    expect(tex).toContain("\\betaImpact{");
    expect(tex).toContain("\\label{finding:F-1}");
    expect(tex).toContain("\\ref{b-finding:F-1}");
  });

  itKitCode(
    "a prefixed kit's alias of its own component resolves to the prefixed one",
    async () => {
      const { components } = await resolve("base", [ALPHA, BETA_B]);
      expect(components["b-issue"]?.sourcePath).toBe(components["b-finding"]?.sourcePath);
      expect(components["b-issue"]).toMatchObject({
        kit: "@fixture/beta-kit",
        refType: "b-finding",
        defaults: { title: "Issue" },
      });
    },
  );

  it("a prefix does not change the reference type of an aliased base component", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "kit.yaml": "components: { picture: { extends: base.figure } }",
    });
    const resolved = await resolve("base", [{ ...X, prefix: "p" }]);
    expect(resolved.components["p-picture"]?.refType).toBe("fig");
    expect(resolved.refTypes).not.toContain("p-fig");
  });

  it("rejects one reference type declared by two kits under different names", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "components/bug.component.yaml": componentYaml("bug", "ref: finding\n"),
    });
    await expect(resolve("base", [ALPHA, X])).rejects.toThrow(
      /@fixture\/alpha-kit.*@x\/kit.*reference type 'finding'.*\{ kit: "@x\/kit", prefix: /,
    );
    expect((await resolve("base", [ALPHA, { ...X, prefix: "x" }])).refTypes).toContain("x-finding");
  });

  it.each(["fig", "tab", "section"])("rejects a kit that declares the type %s", async (type) => {
    writeKit(kitsDir, "x", "@x/kit", {
      "components/pic.component.yaml": componentYaml("pic", `ref: ${type}\n`),
    });
    for (const use of [X, { ...X, prefix: "p" }]) {
      await expect(resolve("base", [use])).rejects.toThrow(
        new RegExp(`@x/kit.*'pic'.*reference type '${type}'`),
      );
    }
  });

  it("warns when two kits give a token different defaults; the first wins", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "kit.yaml": 'tokens: { colors: { alphaMark: "#FFFFFF", own: "#000000" } }',
    });
    const resolved = await resolve("base", [ALPHA, X]);
    expect(resolved.style?.tokens.colors).toMatchObject({ alphaMark: "#112233", own: "#000000" });
    expect(resolved.warnings).toHaveLength(1);
    expect(resolved.warnings[0]?.severity).toBe("warning");
    expect(resolved.warnings[0]?.message).toMatch(/'alphaMark'.*@fixture\/alpha-kit.*@x\/kit/);
  });

  it("warns when a token is a colour in one kit and a spacing in another", async () => {
    writeKit(kitsDir, "x", "@x/kit", { "kit.yaml": "tokens: { spacing: { alphaMark: 1em } }" });
    const resolved = await resolve("base", [ALPHA, X]);
    expect(resolved.warnings).toHaveLength(1);
    expect(resolved.style?.tokens.spacing).not.toHaveProperty("alphaMark");
  });

  it("compares tokens by the LaTeX name they get, so only one definition is written", async () => {
    writeKit(kitsDir, "x", "@x/kit", { "kit.yaml": 'tokens: { colors: { mark: "#111111" } }' });
    writeKit(kitsDir, "y", "@y/kit", { "kit.yaml": 'tokens: { colors: { Mark: "#111111" } }' });
    const resolved = await resolve("base", [X, Y]);
    const latex = compileStyle(resolved.style as StyleConfig);
    expect(latex.split("\\newcommand{\\druckMark}")).toHaveLength(2);
    expect(resolved.warnings).toHaveLength(1);
    expect(resolved.warnings[0]?.message).toMatch(/'mark'.*@x\/kit.*'Mark'.*@y\/kit/);
  });

  it("accepts the same token default twice", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "kit.yaml": 'tokens: { colors: { alphaMark: "#112233" } }',
    });
    expect((await resolve("base", [ALPHA, X])).warnings).toEqual([]);
  });

  it("merges identical frontmatter fields and rejects different ones", async () => {
    writeKit(kitsDir, "x", "@x/kit", { "kit.yaml": "frontmatter: { client: { type: string } }" });
    writeKit(kitsDir, "y", "@y/kit", {
      "kit.yaml": "frontmatter: { client: { required: false }, phase: {} }",
    });
    const { frontmatter } = await resolve("base", [X, Y]);
    expect(Object.keys(frontmatter ?? {})).toEqual(
      expect.arrayContaining(["title", "client", "phase"]),
    );
    writeKit(kitsDir, "y", "@y/kit", { "kit.yaml": "frontmatter: { client: { required: true } }" });
    await expect(resolve("base", [X, Y])).rejects.toThrow(/@x\/kit.*@y\/kit.*'client'/);
  });
});

describe("kits and base", () => {
  it.each([
    ["components: { callout: { source: c.yaml } }", "'callout'"],
    ['tokens: { colors: { accent: "#000000" } }', "'accent'"],
    ["tokens: { spacing: { accent: 1em } }", "'accent'"],
    ['tokens: { colors: { Accent: "#000000" } }', "'Accent'"],
    ["frontmatter: { title: {} }", "'title'"],
  ])("rejects a kit with %s", async (yaml, key) => {
    writeKit(kitsDir, "x", "@x/kit", { "kit.yaml": yaml });
    for (const use of [X, { ...X, prefix: "p" }]) {
      const error = (await resolve("base", [use]).catch((e: Error) => e)) as Error;
      expect(error.message).toContain("@x/kit");
      expect(error.message).toContain(key);
    }
  });

  it("rejects a prefix that turns a kit component into a base component", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "components/summary.component.yaml": componentYaml("summary"),
    });
    await expect(resolve("base", [{ ...X, prefix: "todo" }])).rejects.toThrow(
      /prefix 'todo'.*@x\/kit.*'todo-summary'/,
    );
  });

  it.each(["nope", "base.nope", "base.own", "@fixture/alpha-kit.finding"])(
    "rejects a kit alias of %s",
    async (target) => {
      writeKit(kitsDir, "x", "@x/kit", {
        "kit.yaml": `components: { a: { extends: "${target}" } }`,
        "components/own.component.yaml": componentYaml("own"),
      });
      const error = (await resolve("base", [ALPHA, X]).catch((e: Error) => e)) as Error;
      expect(error.message).toMatch(/Kit '@x\/kit'.*'a'/);
      expect(error.message).toContain(target);
    },
  );

  it.each(["own", "@x/kit.own"])("accepts a kit alias of its own component as %s", async (t) => {
    writeKit(kitsDir, "x", "@x/kit", {
      "kit.yaml": `components: { a: { extends: "${t}" } }`,
      "components/own.component.yaml": componentYaml("own"),
    });
    const { components } = await resolve("base", [{ ...X, prefix: "p" }]);
    expect(components["p-a"]?.def.meta.name).toBe("own");
  });

  it("a kit's alias of a base component follows the template's restyle", async () => {
    writeTemplate("", { "components/callout.component.yaml": componentYaml("callout") });
    const { components } = await resolve("mine", [ALPHA]);
    expect(components["heads-up"]?.sourcePath).toBe(
      path.join(templatesDir, "mine/components/callout.component.yaml"),
    );
    expect(components["heads-up"]).toMatchObject({
      kit: "@fixture/alpha-kit",
      defaults: { variant: "warn" },
    });
  });
});

describe("kits and the template", () => {
  it("the template's value for a kit token wins without a warning", async () => {
    writeTemplate('style: { tokens: { colors: { alphaMark: "#ABCDEF" } } }');
    const resolved = await resolve("mine", [ALPHA]);
    expect(resolved.style?.tokens.colors?.alphaMark).toBe("#ABCDEF");
    expect(resolved.warnings).toEqual([]);
  });

  it("does not warn about a token of two kits that a template in the chain sets", async () => {
    writeKit(kitsDir, "x", "@x/kit", { "kit.yaml": 'tokens: { colors: { m: "#111111" } }' });
    writeKit(kitsDir, "y", "@y/kit", { "kit.yaml": 'tokens: { colors: { m: "#222222" } }' });
    writeTemplate('style: { tokens: { colors: { m: "#333333" } } }');
    writeFiles(path.join(templatesDir, "child"), {
      "template.yaml": "name: child\nextends: mine\n",
    });
    expect((await resolve("base", [X, Y])).warnings).toHaveLength(1);
    for (const name of ["mine", "child"]) {
      const resolved = await resolve(name, [X, Y]);
      expect(resolved.style?.tokens.colors?.m).toBe("#333333");
      expect(resolved.warnings).toEqual([]);
    }
  });

  it.each([
    ["source", "components: { finding: { source: f.component.yaml } }"],
    ["extends", "components: { finding: { extends: finding, defaults: { title: x } } }"],
    ["null", "components: { finding: null }"],
    ["a discovered file", ""],
  ])("rejects the template's own entry for a kit component: %s", async (kind, yaml) => {
    const file = kind === "a discovered file" ? "components/finding.component.yaml" : "f.yaml";
    writeTemplate(yaml, { [file]: componentYaml("finding") });
    await expect(resolve("mine", [ALPHA])).rejects.toThrow(
      /Template 'mine'.*'finding'.*@fixture\/alpha-kit.*overrides/,
    );
  });

  it("says that a kit's component cannot be removed", async () => {
    writeTemplate("components: { finding: null }");
    const error = (await resolve("mine", [ALPHA]).catch((e: Error) => e)) as Error;
    expect(error.message).toMatch(
      /'mine' cannot remove 'finding'.*active kit '@fixture\/alpha-kit'/,
    );
    expect(error.message).not.toContain("To keep both");
  });

  it.each([
    ["extends: finding, defaults: { title: x }", '{ defaults: { "title": "x" } }'],
    [
      "extends: alpha.finding, defaults: { title: x }, description: D",
      '{ defaults: { "title": "x" }, description: "D" }',
    ],
    ["extends: base.finding, example: E", '{ example: "E" }'],
    ["extends: finding", "{ defaults: { <param>: <value> } }"],
  ])("shows the same change under overrides for an entry with %s", async (entry, shown) => {
    writeTemplate(`components: { finding: { ${entry} } }`);
    for (const [use, name] of [
      [ALPHA, "finding"],
      [{ ...ALPHA, prefix: "p" }, "p-finding"],
    ] as const) {
      writeTemplate(`components: { ${name}: { ${entry} } }`);
      const error = (await resolve("mine", [use]).catch((e: Error) => e)) as Error;
      expect(error.message).toContain(`overrides: { "@fixture/alpha-kit": { finding: ${shown} } }`);
      expect(error.message).not.toContain("source:");
    }
  });

  it("shows the source form when the entry extends another component", async () => {
    writeTemplate("components: { finding: { extends: base.callout, defaults: { title: x } } }");
    await expect(resolve("mine", [ALPHA])).rejects.toThrow(
      /To redraw it.*finding: \{ source: components\/finding.ts \}/,
    );
  });

  it.each([
    ["a discovered YAML file", "", "components/impact.component.yaml"],
    ["a discovered TypeScript file", "", "components/impact.ts"],
    ["a YAML source", "components: { impact: { source: parts/box.yaml } }", "parts/box.yaml"],
    ["a TypeScript source", "components: { impact: { source: ./box.ts } }", "./box.ts"],
  ])("the hint names the file the template has: %s", async (_kind, yaml, file) => {
    writeKit(kitsDir, "x", "@x/kit", {
      "components/impact.component.yaml": componentYaml("impact"),
    });
    writeTemplate(yaml, { [file]: file.endsWith(".ts") ? "" : componentYaml("impact") });
    await expect(resolve("mine", [X])).rejects.toThrow(
      `overrides: { "@x/kit": { impact: { source: ${file} } } }`,
    );
  });

  it("shows the short name of an official kit first in the list of available kits", async () => {
    writeKit(kitsDir, "sample", "@druckform/sample-kit", {});
    writeKit(kitsDir, "x", "@x/kit", {});
    await expect(resolve("base", [{ kit: "nope" }])).rejects.toThrow(
      "Kit 'nope' is not available. Available kits: sample (@druckform/sample-kit), " +
        '"@fixture/alpha-kit", "@fixture/beta-kit", "@fixture/styled-kit", "@x/kit".',
    );
  });

  it("the overrides hint uses the component's name without the prefix", async () => {
    writeTemplate("", { "components/b-finding.component.yaml": componentYaml("b-finding") });
    await expect(resolve("mine", [BETA_B])).rejects.toThrow(
      /'b-finding'.*overrides: \{ "@fixture\/beta-kit": \{ finding: /,
    );
  });

  itKitCode(
    "the template's own component is fine while the kit is inactive or prefixed",
    async () => {
      writeTemplate("", { "components/finding.component.yaml": componentYaml("finding") });
      expect((await resolve("mine")).components.finding?.kit).toBeUndefined();
      const { components } = await resolve("mine", [BETA_B]);
      expect(components.finding?.kit).toBeUndefined();
      expect(components["b-finding"]?.kit).toBe("@fixture/beta-kit");
    },
  );

  it("the template can add an alias of a kit component under a new name", async () => {
    writeTemplate("components: { key-finding: { extends: finding, defaults: { title: Key } } }");
    const { components } = await resolve("mine", [ALPHA]);
    expect(components["key-finding"]).toMatchObject({
      refType: "finding",
      defaults: { title: "Key" },
    });
    expect(components["key-finding"]?.kit).toBeUndefined();
  });

  itKitCode("an alias that names the kit follows that kit's prefix", async () => {
    writeTemplate('components: { key: { extends: "@fixture/beta-kit.finding" } }');
    const { components } = await resolve("mine", [ALPHA, BETA_B]);
    expect(components.key?.sourcePath).toBe(components["b-finding"]?.sourcePath);
    expect(components.key?.refType).toBe("b-finding");
  });

  it("an alias can name an official kit by its short name", async () => {
    writeKit(kitsDir, "demo", "@druckform/demo-kit", {
      "components/finding.component.yaml": componentYaml("finding"),
    });
    writeTemplate("components: { key: { extends: demo.finding } }");
    const { components } = await resolve("mine", [ALPHA, { kit: "demo", prefix: "d" }]);
    expect(components.key?.sourcePath).toBe(components["d-finding"]?.sourcePath);
  });

  it("an alias of a component of an inactive kit is an error, not another kit's", async () => {
    writeTemplate('components: { key: { extends: "@fixture/beta-kit.finding" } }');
    await expect(resolve("mine", [ALPHA])).rejects.toThrow(
      /'mine'.*'key'.*@fixture\/beta-kit.*not active.*use/,
    );
  });

  it("an inactive kit is named although its default template has the same address", async () => {
    writeTemplate('components: { key: { extends: "@fixture/alpha-kit.finding" } }');
    await expect(resolve("mine", [BETA])).rejects.toThrow(/@fixture\/alpha-kit.*not active/);
  });

  it("an alias of a component the kit lacks is an error, not another kit's", async () => {
    writeKit(kitsDir, "x", "@x/kit", { "components/a.component.yaml": componentYaml("a") });
    writeTemplate('components: { key: { extends: "@x/kit.finding" } }');
    for (const use of [X, { ...X, prefix: "p" }]) {
      await expect(resolve("mine", [ALPHA, use])).rejects.toThrow(
        /'mine'.*'key'.*@x\/kit.*no component 'finding'/,
      );
    }
  });

  it("an owner that is a template still names that template's component", async () => {
    writeKit(kitsDir, "x", "@x/kit", {
      "templates/a/template.yaml": "name: a\nextends: base\n",
      "templates/a/components/own.component.yaml": componentYaml("own"),
      "templates/b/template.yaml":
        'name: b\nextends: "@x/kit/a"\ncomponents: { k: { extends: "@x/kit/a.own" } }\n',
    });
    expect((await resolve("@x/kit/b")).components.k?.def.meta.name).toBe("own");
    fs.renameSync(path.join(kitsDir, "x/templates/a"), path.join(kitsDir, "x/templates/default"));
    writeFiles(kitsDir, {
      "x/templates/b/template.yaml":
        'name: b\nextends: "@x/kit"\ncomponents: { k: { extends: "@x/kit.own" } }\n',
    });
    for (const use of [[], [X]]) {
      expect((await resolve("@x/kit/b", use)).components.k?.def.meta.name).toBe("own");
    }
  });
});

describe("a kit's alias of ref", () => {
  beforeEach(() => {
    writeKit(kitsDir, "x", "@x/kit", {
      "kit.yaml":
        "components: { fref: { extends: base.ref, defaults: { kind: own } }, " +
        "fref2: { extends: fref }, figref: { extends: base.ref, defaults: { kind: fig } } }",
      "components/own.component.yaml": componentYaml("own", "ref: own\n"),
    });
    writeKit(kitsDir, "y", "@y/kit", {
      "components/other.component.yaml": componentYaml("other", "ref: own\n"),
    });
  });

  it("points at the kit's prefixed type", async () => {
    const tex = compose(
      await resolve("base", [{ ...X, prefix: "r" }]),
      ":r-fref[A] :r-fref2[B] :r-figref[C] :r-fref[D]{kind=fig}",
    );
    for (const label of ["r-own:A", "r-own:B", "fig:C", "fig:D"]) {
      expect(tex).toContain(`\\ref{${label}}`);
    }
  });

  it("does not point at another kit's type of the same name", async () => {
    const tex = compose(
      await resolve("base", [Y, { ...X, prefix: "r" }]),
      ":r-fref[A] :r-fref[B]{kind=own}",
    );
    expect(tex).toContain("\\ref{r-own:A}");
    expect(tex).toContain("\\ref{own:B}");
  });

  it("keeps the kit's type in a template's alias, unless the template sets kind", async () => {
    writeTemplate(
      "components: { t1: { extends: r-fref }, t2: { extends: r-fref, defaults: { kind: own } } }",
    );
    const { components } = await resolve("mine", [Y, { ...X, prefix: "r" }]);
    expect(components.t1?.defaults.kind).toBe("r-own");
    expect(components.t2?.defaults.kind).toBe("own");
  });

  it("changes nothing without a prefix", async () => {
    const { components } = await resolve("base", [X]);
    expect(components.fref?.defaults.kind).toBe("own");
  });
});
