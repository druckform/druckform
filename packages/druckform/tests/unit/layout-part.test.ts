import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compareDefs } from "../../src/component/compat.js";
import { loadComponent } from "../../src/component/loader.js";
import { unknownComponentHint } from "../../src/kit/hint.js";
import type { KitUse } from "../../src/kit/use.js";
import { composeDocument } from "../../src/latex/composer.js";
import { DocumentError } from "../../src/parse/document-error.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { ProjectError } from "../../src/project/project.js";
import { Sandbox } from "../../src/sandbox/sandbox.js";
import type { ComponentDef, ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { BUNDLED_TEMPLATES_DIR, loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

const PART = "form: part\n";
const IN_TEXT = "'letterhead' is a part of the page layout and can't be used in the text";

let root: string;
let project: string;
const sandboxes: Sandbox[] = [];

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-part-")));
  project = path.join(root, "project");
  writeFiles(project, { "druckform.yaml": "" });
});
afterEach(() => {
  for (const s of sandboxes.splice(0)) s.close();
  fs.rmSync(root, { recursive: true, force: true });
});

/** The source of a TypeScript part. */
function partTs(schema = "z.object({})", acceptsChildren = false): string {
  return (
    'import { z } from "zod";\n' +
    `export const schema = ${schema};\n` +
    `export const meta = { name: "letterhead", description: "L", form: "part", acceptsChildren: ${acceptsChildren} };\n` +
    'export const render = () => "HEAD";\n'
  );
}

type Loader = (source: string) => Promise<ComponentDef>;

function write(file: string, source: string): string {
  writeFiles(root, { [file]: source });
  return path.join(root, file);
}

const yaml: Loader = (source) => loadComponent(write("letterhead.component.yaml", source), root);
const inProcess: Loader = (source) => loadComponent(write("letterhead.ts", source), root);
/** Loads the component as one of a user's template, whose code runs in a process of its own. */
const restricted: Loader = (source) => {
  const sourcePath = write("user/acme/components/letterhead.ts", source);
  const sandbox = new Sandbox({
    bundledDirs: [BUNDLED_TEMPLATES_DIR],
    kits: [],
    userTemplatesDir: path.join(root, "user"),
    mode: "none",
  });
  sandboxes.push(sandbox);
  return sandbox.load({ sourcePath, templateDir: path.join(root, "user/acme") });
};

describe("loading a part", () => {
  it.each<[string, Loader, string]>([
    ["YAML", yaml, componentYaml("letterhead", PART)],
    ["YAML without params", yaml, `name: letterhead\ndescription: L\n${PART}emits: HEAD\n`],
    ["TypeScript", inProcess, partTs()],
    ["TypeScript in a restricted process", restricted, partTs()],
  ])("accepts %s", async (_, load, source) => {
    const def = await load(source);
    expect(def.meta.form).toBe("part");
    expect(def.meta.acceptsChildren).toBe(false);
    expect(def.checks.paramNames()).toEqual([]);
  });

  const WITH_PARAM = `name: letterhead\ndescription: L\n${PART}params: { size: { type: string } }\nemits: HEAD\n`;
  it.each<[string, Loader, string]>([
    ["YAML", yaml, WITH_PARAM],
    ["TypeScript", inProcess, partTs("z.object({ size: z.string().optional() })")],
    ["TypeScript that takes any param", inProcess, partTs("z.looseObject({})")],
    ["TypeScript without an object schema", inProcess, partTs("z.record(z.string(), z.string())")],
    [
      "TypeScript in a restricted process",
      restricted,
      partTs("z.object({ size: z.string().optional() })"),
    ],
    [
      "TypeScript that takes any param, in a restricted process",
      restricted,
      partTs("z.looseObject({})"),
    ],
    [
      "TypeScript without an object schema, in a restricted process",
      restricted,
      partTs("z.record(z.string(), z.string())"),
    ],
  ])("rejects params in %s", async (_, load, source) => {
    await expect(load(source)).rejects.toThrow(
      /letterhead\.(ts|component\.yaml) is a part of the page layout .* no options/,
    );
  });

  it.each<[string, Loader, string]>([
    ["YAML", yaml, componentYaml("letterhead", `${PART}slots: { children: true }\n`)],
    ["TypeScript", inProcess, partTs(undefined, true)],
    ["TypeScript in a restricted process", restricted, partTs(undefined, true)],
  ])("rejects content in %s", async (_, load, source) => {
    await expect(load(source)).rejects.toThrow(
      /letterhead\.(ts|component\.yaml) is a part of the page layout .* no content/,
    );
  });
});

function catalog() {
  return loadCatalog({ kitDirs: [path.join(root, "kits")], projectFrom: project });
}

function resolve(template: string, use: KitUse[] = []): Promise<ResolvedTemplate> {
  const { templates, kits, project: found } = catalog();
  return resolveTemplate(template, templates, { kits, use, ...(found ? { project: found } : {}) });
}

const TEMPLATE = "name: acme\nextends: base\n";
const LETTERHEAD = componentYaml("letterhead", PART);

describe("where a part may be", () => {
  const USE: KitUse[] = [{ kit: "@x/kit" }];

  it("rejects a part in a kit's components", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "components/letterhead.component.yaml": LETTERHEAD,
    });
    const message = /^Kit '@x\/kit' cannot define 'letterhead': .*part of the page layout/;
    await expect(resolve("base", USE)).rejects.toThrow(message);
    // Named as in the kit.
    await expect(resolve("base", [{ kit: "@x/kit", prefix: "p" }])).rejects.toThrow(message);
  });

  it("rejects a part in a kit's components that a template redraws", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "components/letterhead.component.yaml": LETTERHEAD,
    });
    writeFiles(project, {
      "templates/acme/template.yaml": `${TEMPLATE}overrides: { "@x/kit": { letterhead: { source: own.component.yaml } } }\n`,
      "templates/acme/own.component.yaml": componentYaml("letterhead"),
    });
    await expect(resolve("acme", USE)).rejects.toThrow(/^Kit '@x\/kit' cannot define 'letterhead'/);
  });

  it("rejects a part in a project's components folder", async () => {
    writeFiles(project, { "components/letterhead.component.yaml": LETTERHEAD });
    const err = await resolve("base").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProjectError);
    expect((err as Error).message).toContain(
      `The project component 'letterhead' (${path.join(project, "components/letterhead.component.yaml")}) is a part of the page layout`,
    );
  });

  it("accepts a part in a template of a kit", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "templates/default/template.yaml": "name: t\nextends: base\n",
      "templates/default/components/letterhead.component.yaml": LETTERHEAD,
      "components/note2.component.yaml": componentYaml("note2"),
    });
    const { components } = await resolve("@x/kit", USE);
    expect(components.letterhead?.def.meta.form).toBe("part");
  });

  it("accepts a part in a template of a project, and its alias is a part", async () => {
    writeFiles(project, {
      "templates/acme/template.yaml": `${TEMPLATE}components: { head: { extends: acme.letterhead } }\n`,
      "templates/acme/components/letterhead.component.yaml": LETTERHEAD,
    });
    const { components } = await resolve("acme");
    expect(components.letterhead?.def.meta.form).toBe("part");
    expect(components.head?.def.meta.form).toBe("part");
  });
});

describe("a part in the text", () => {
  async function compose(markdown: string, visible = false): Promise<string> {
    writeFiles(project, {
      "templates/acme/template.yaml": TEMPLATE,
      "templates/acme/components/letterhead.component.yaml": LETTERHEAD,
    });
    const template = await resolve("acme");
    return composeDocument(
      parseMarkdownString(markdown),
      template,
      template.style as StyleConfig,
      new Map(),
      root,
      root,
      { profile: visible ? "internal" : "client", includeDrafts: visible },
    ).tex;
  }

  it.each([
    "Hello\n\n:::letterhead\nx\n:::",
    "Hello\n\n::letterhead",
    "Hello\n\na :letterhead[x] b",
  ])("stops the composer: %j", async (markdown) => {
    await expect(compose(markdown)).rejects.toThrow(IN_TEXT);
  });

  it("is reported with its line for a block", async () => {
    const err = await compose("Hello\n\n::letterhead").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DocumentError);
    expect(err).toMatchObject({ line: 3 });
  });

  it.each(["::letterhead{draft}", "::letterhead{audience=internal}", "a :letterhead[x]{draft} b"])(
    "is skipped when hidden: %s",
    async (markdown) => {
      await expect(compose(markdown)).resolves.not.toContain("letterhead");
      await expect(compose(markdown, true)).rejects.toThrow(IN_TEXT);
    },
  );
});

describe("a part and another form of one name", () => {
  it("is an incompatible override", async () => {
    const part = await yaml(LETTERHEAD);
    const block = await yaml(componentYaml("letterhead"));
    expect(compareDefs("letterhead", part, block)).toEqual(["form 'container' instead of 'part'"]);
    expect(compareDefs("letterhead", block, part)).toEqual(["form 'part' instead of 'container'"]);
    expect(compareDefs("letterhead", part, part)).toEqual([]);
  });

  it("is not suggested to the author of a document", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "components/stamp.component.yaml": componentYaml("stamp"),
    });
    writeFiles(project, {
      "templates/acme/template.yaml": `${TEMPLATE}overrides: { "@x/kit": { stamp: { source: stamp.component.yaml } } }\n`,
      "templates/acme/stamp.component.yaml": componentYaml("stamp", PART),
    });
    const resolved = await resolve("acme", [{ kit: "@x/kit", prefix: "p" }]);
    expect(unknownComponentHint("stamp", catalog(), resolved)).toBe("");
  });
});
