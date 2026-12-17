import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { doctorCommand } from "../../src/commands/doctor.js";
import { lintCommand } from "../../src/commands/lint.js";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type { ResolvedTemplate, StyleConfig, Visibility } from "../../src/sdk/types.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
const v: Visibility = { profile: "client", includeDrafts: false };

let userDir: string;
let templates: Map<string, import("../../src/template/loader.js").TemplateEntry>;
const resolved: Record<string, ResolvedTemplate> = {};

function write(rel: string, content: string): void {
  const file = path.join(userDir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

beforeAll(async () => {
  userDir = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-reftypes-"));
  // A declarative component that declares its own reference type.
  write(
    "legal/template.yaml",
    "name: legal\nextends: base\ncomponents:\n  clause:\n    source: components/clause.component.yaml\n",
  );
  write(
    "legal/components/clause.component.yaml",
    [
      "name: clause",
      "description: A numbered clause",
      "ref: clause",
      "form: leaf",
      "params:",
      "  id: { type: string, required: true }",
      'emits: "\\\\label{{{label}}}"',
      "",
    ].join("\n"),
  );
  // A custom figure that does not declare a type of its own.
  write(
    "plainfig/template.yaml",
    "name: plainfig\nextends: base\ncomponents:\n  figure:\n    source: components/figure.ts\n",
  );
  write(
    "plainfig/components/figure.ts",
    [
      'import { z } from "zod";',
      "export const schema = z.object({ id: z.string().optional() });",
      'export const meta = { name: "figure", description: "d", acceptsChildren: true };',
      "export const render = (p: { id?: string }, c: string, ctx: { label(id: string): string }) =>",
      '  "FIG[" + (p.id ? ctx.label(p.id) : "") + "]" + c;',
      "",
    ].join("\n"),
  );
  // A component without any reference type that asks for a label.
  write(
    "untyped/template.yaml",
    "name: untyped\nextends: base\ncomponents:\n  thing:\n    source: components/thing.ts\n",
  );
  write(
    "untyped/components/thing.ts",
    [
      'import { z } from "zod";',
      "export const schema = z.object({});",
      'export const meta = { name: "thing", description: "d", acceptsChildren: false, form: "leaf" as const };',
      'export const render = (_p: unknown, _c: string, ctx: { label(id: string): string }) => ctx.label("x");',
      "",
    ].join("\n"),
  );
  templates = loadAllTemplates(BUNDLED, userDir);
  const { kits } = loadCatalog();
  for (const name of ["base", "consulting", "legal", "plainfig", "untyped"]) {
    resolved[name] = await resolveTemplate(name, templates, { kits });
  }
});

afterAll(() => fs.rmSync(userDir, { recursive: true, force: true }));

function tex(md: string, template = "base"): string {
  const doc = parseMarkdownString(md);
  const filtered = { ...doc, nodes: filterVisible(doc.nodes, v) };
  return composeDocument(
    filtered,
    resolved[template] as ResolvedTemplate,
    style,
    new Map(),
    BUNDLED,
    undefined,
    v,
  ).tex;
}

async function lint(md: string, template: string) {
  const file = path.join(userDir, "doc.md");
  fs.writeFileSync(file, md);
  const writes: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    writes.push(String(s));
    return true;
  });
  vi.spyOn(process, "exit").mockImplementation((() => {
    throw new Error("exit");
  }) as never);
  process.env.DRUCKFORM_TEMPLATES_DIR = userDir;
  try {
    await lintCommand(template, file, undefined, true);
  } catch {
    // lint exits non-zero on errors
  } finally {
    vi.restoreAllMocks();
    Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  }
  return JSON.parse(writes.join("")).findings as Array<{ severity: string; component: string }>;
}

describe("reference types", () => {
  it("defaults :ref to the fig type", () => {
    expect(tex(":ref[a b]")).toContain("\\ref{fig:a-b}");
  });

  it("accepts a type that a template component declares", () => {
    expect(tex(":ref[F-01]{kind=finding}", "consulting")).toContain("\\ref{finding:F-01}");
  });

  it("rejects a type no component of the template declares, listing the valid ones", () => {
    expect(() => tex(":ref[F-01]{kind=finding}", "base")).toThrow(
      /Unknown reference type 'finding'.*fig, section, tab/,
    );
  });

  it("collects the types of the template plus fig, tab and section", () => {
    expect(resolved.base?.refTypes).toEqual(expect.arrayContaining(["fig", "tab", "section"]));
    expect(resolved.consulting?.refTypes).toContain("finding");
    expect(resolved.legal?.refTypes).toContain("clause");
  });

  it("lint reports an unknown kind as an error on ref", async () => {
    const findings = await lint(":ref[x]{kind=nope}\n", "base");
    expect(findings).toContainEqual(
      expect.objectContaining({ severity: "error", component: "ref" }),
    );
  });

  it("lint accepts a declared kind", async () => {
    const findings = await lint(":ref[F-01]{kind=finding}\n", "consulting");
    expect(findings.filter((f) => f.component === "ref")).toEqual([]);
  });

  it("a YAML component with ref: fills {{label}} from its id param", () => {
    expect(tex('::clause{id="C 1"}', "legal")).toContain("\\label{clause:C-1}");
  });

  it("a custom figure without meta.ref inherits fig from the component it replaces", () => {
    const figure = resolved.plainfig?.components.figure;
    expect(figure?.refType).toBe("fig");
    expect(figure?.replaces?.meta.name).toBe("figure");
    expect(tex(':::figure{id="arch"}\nbody\n:::', "plainfig")).toContain("FIG[fig:arch]");
  });

  it("a component that declares no type cannot ask for a label", () => {
    expect(() => tex("::thing", "untyped")).toThrow(/does not declare a reference type/);
  });
});

describe("override chains", () => {
  it("replaces is the directly replaced definition and refType falls back through it", async () => {
    write(
      "figa/template.yaml",
      "name: figa\nextends: base\ncomponents:\n  figure:\n    source: components/figure.ts\n",
    );
    write(
      "figa/components/figure.ts",
      [
        'import { z } from "zod";',
        "export const schema = z.object({});",
        'export const meta = { name: "figure-a", description: "d", acceptsChildren: true };',
        'export const render = () => "A";',
        "",
      ].join("\n"),
    );
    write(
      "figb/template.yaml",
      "name: figb\nextends: figa\ncomponents:\n  figure:\n    source: components/figure.ts\n",
    );
    write(
      "figb/components/figure.ts",
      [
        'import { z } from "zod";',
        "export const schema = z.object({});",
        'export const meta = { name: "figure-b", description: "d", acceptsChildren: true };',
        'export const render = () => "B";',
        "",
      ].join("\n"),
    );
    const t = await resolveTemplate("figb", loadAllTemplates(BUNDLED, userDir));
    expect(t.components.figure?.replaces?.meta.name).toBe("figure-a");
    expect(t.components.figure?.refType).toBe("fig");
    // Inherited components replace nothing.
    expect(t.components.callout?.replaces).toBeUndefined();
  });
});

describe("doctor and {{label}}", () => {
  async function doctor(template: string) {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });
    vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("exit");
    }) as never);
    process.env.DRUCKFORM_TEMPLATES_DIR = userDir;
    try {
      await doctorCommand(template, true);
    } catch {
      // doctor exits non-zero on errors
    } finally {
      vi.restoreAllMocks();
      Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
    }
    return JSON.parse(writes.join("")).findings as Array<{ message: string }>;
  }

  it("accepts {{label}} in a component that has ref: and an id param", async () => {
    expect(await doctor("legal")).toEqual([]);
  });

  it("flags {{label}} in a component without ref:", async () => {
    write(
      "nolabel/template.yaml",
      "name: nolabel\nextends: base\ncomponents:\n  clause:\n    source: components/clause.component.yaml\n",
    );
    write(
      "nolabel/components/clause.component.yaml",
      [
        "name: clause",
        "description: A clause",
        "form: leaf",
        "params:",
        "  id: { type: string, required: true }",
        'emits: "\\\\label{{{label}}}"',
        "",
      ].join("\n"),
    );
    const findings = await doctor("nolabel");
    expect(findings.some((f) => f.message.includes("{{label}}"))).toBe(true);
  });
});

describe("aliases, removal and literal labels", () => {
  const figureSource = (extra: string) =>
    [
      'import { z } from "zod";',
      "export const schema = z.object({});",
      'export const meta = { name: "figure", description: "d", acceptsChildren: true };',
      `export const render = () => ${extra};`,
      "",
    ].join("\n");

  it("an alias of a custom figure keeps refType but replaces nothing", async () => {
    write(
      "figalias/template.yaml",
      "name: figalias\nextends: base\ncomponents:\n  figure:\n    source: components/figure.ts\n  fig2:\n    extends: base.figure\n",
    );
    write("figalias/components/figure.ts", figureSource('"X"'));
    const t = await resolveTemplate("figalias", loadAllTemplates(BUNDLED, userDir));
    expect(t.components.figure?.replaces).toBeDefined();
    expect(t.components.fig2?.refType).toBe("fig");
    expect(t.components.fig2?.replaces).toBeUndefined();
  });

  it("a component removed with null and added again replaces nothing", async () => {
    const gadget = [
      'import { z } from "zod";',
      "export const schema = z.object({});",
      'export const meta = { name: "gadget", description: "d", acceptsChildren: true };',
      'export const render = () => "X";',
      "",
    ].join("\n");
    write(
      "withgadget/template.yaml",
      "name: withgadget\nextends: base\ncomponents:\n  gadget:\n    source: components/gadget.ts\n",
    );
    write("withgadget/components/gadget.ts", gadget);
    write(
      "nogadget/template.yaml",
      "name: nogadget\nextends: withgadget\ncomponents:\n  gadget: null\n",
    );
    write(
      "readd/template.yaml",
      "name: readd\nextends: nogadget\ncomponents:\n  gadget:\n    source: components/gadget.ts\n",
    );
    write("readd/components/gadget.ts", gadget);
    const t = await resolveTemplate("readd", loadAllTemplates(BUNDLED, userDir));
    expect(t.components.gadget).toBeDefined();
    expect(t.components.gadget?.replaces).toBeUndefined();
  });

  it("a custom figure with a literal fig: label still answers :ref", async () => {
    write(
      "literal/template.yaml",
      "name: literal\nextends: base\ncomponents:\n  figure:\n    source: components/figure.ts\n",
    );
    write("literal/components/figure.ts", figureSource("`\\\\label{fig:id}`"));
    resolved.literal = await resolveTemplate("literal", loadAllTemplates(BUNDLED, userDir));
    expect(tex(":ref[id]", "literal")).toContain("\\ref{fig:id}");
  });
});
