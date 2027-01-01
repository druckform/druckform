import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KitUse } from "../../src/kit/use.js";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { ProjectClashError } from "../../src/project/components.js";
import { ProjectError } from "../../src/project/project.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import {
  addConsultingKit,
  CONSULTING_NEEDS_NODE_26,
  RUNS_KIT_CODE,
} from "../helpers/consulting-kit.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

const CONSULTING: KitUse = { kit: "consulting" };
const X: KitUse = { kit: "@x/kit" };

let root: string;
let project: string;
beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-components-")));
  project = path.join(root, "project");
  writeFiles(project, { "druckform.yaml": "" });
  await addConsultingKit({ global: false, cwd: project });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** Resolves for a document in the project. */
function resolve(template = "base", use: KitUse[] = []): Promise<ResolvedTemplate> {
  const catalog = loadCatalog({
    userTemplatesDir: path.join(root, "env"),
    kitDirs: [path.join(root, "kits")],
    projectFrom: project,
  });
  if (!catalog.project) throw new Error("no project");
  const { templates, kits } = catalog;
  return resolveTemplate(template, templates, { kits, use, project: catalog.project });
}

async function failure(template?: string, use?: KitUse[]): Promise<Error> {
  const result = await resolve(template, use).catch((e: Error) => e);
  if (!(result instanceof Error)) throw new Error("resolved without an error");
  return result;
}

const componentFile = (name: string) =>
  path.join(project, "components", `${name.replace(":", "-")}.component.yaml`);

/** Writes a project component and returns the path of its file. */
function writeComponent(name: string, extra = ""): string {
  const file = componentFile(name);
  writeFiles(path.dirname(file), { [path.basename(file)]: componentYaml(name, extra) });
  return file;
}

/** Writes the template `acme` that extends base. */
function writeTemplate(yaml = "", files: Record<string, string> = {}, dir = "project/templates") {
  writeFiles(path.join(root, dir, "acme"), {
    "template.yaml": `name: acme\nextends: base\n${yaml}`,
    ...files,
  });
}

function compose(template: ResolvedTemplate, markdown: string): string {
  const style = template.style as StyleConfig;
  return composeDocument(parseMarkdownString(markdown), template, style, new Map(), root).tex;
}

describe("the components of a project", () => {
  it.each([
    ["base", "base", undefined],
    ["a project template", "acme", "project/templates"],
    ["a template from another templates folder", "acme", "env"],
  ])("are active with %s", async (_, template, dir) => {
    const file = writeComponent("signature");
    if (dir) writeTemplate("", {}, dir);
    const entry = (await resolve(template)).components.signature;
    expect(entry).toMatchObject({ sourcePath: file, templateDir: project, defaults: {} });
    expect(entry).not.toHaveProperty("kit");
  });

  it.skipIf(RUNS_KIT_CODE)("cannot use the consulting kit's code below Node 26", async () => {
    expect((await failure("base", [CONSULTING])).message).toBe(CONSULTING_NEEDS_NODE_26);
  });

  it.runIf(RUNS_KIT_CODE)("come after base and the kits and before the template's", async () => {
    writeComponent("signature");
    writeTemplate("", { "components/own.component.yaml": componentYaml("own") });
    const names = Object.keys((await resolve("acme", [CONSULTING])).components);
    const order = ["callout", "finding", "signature", "own"].map((n) => names.indexOf(n));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(names.slice(-2)).toEqual(["signature", "own"]);
  });

  it("can be written in TypeScript", async () => {
    writeFiles(project, {
      "components/signature.ts":
        'import { Tex } from "@druckform/core";\nimport { z } from "zod";\n' +
        "export const schema = z.object({ name: z.string() });\n" +
        'export const meta = { name: "signature", description: "S", acceptsChildren: false };\n' +
        // biome-ignore lint/suspicious/noTemplateCurlyInString: source of the component
        "export const render = (p: { name: string }) => Tex`SIGNED-${p.name}`;\n",
    });
    expect(compose(await resolve(), ':::signature{name="Ada"}\n:::')).toContain("SIGNED-Ada");
  });

  it("can be the target of a template's alias", async () => {
    const file = writeComponent("signature");
    writeTemplate("components: { sign: { extends: signature, defaults: { a: b } } }\n");
    expect((await resolve("acme")).components.sign).toMatchObject({
      sourcePath: file,
      defaults: { a: "b" },
    });
  });

  it("are not taken for a kit's component of that name", async () => {
    // The template has the kit's name, so `@x/kit.signature` could also mean the template's.
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "components/other.component.yaml": componentYaml("other"),
      "templates/default/template.yaml": "name: t\nextends: base\n",
    });
    writeComponent("signature");
    writeFiles(project, {
      "templates/acme/template.yaml":
        'name: acme\nextends: "@x/kit"\ncomponents: { sign: { extends: "@x/kit.signature" } }\n',
    });
    expect((await failure("acme", [X])).message).toContain(
      "kit '@x/kit' has no component 'signature'",
    );
  });

  it("are optional", async () => {
    expect((await resolve()).components).toHaveProperty("callout");
  });

  it("need a folder", async () => {
    writeFiles(project, { components: "" });
    expect(await failure()).toEqual(
      new ProjectError(`${path.join(project, "components")} is a file, but must be a folder.`),
    );
  });

  it.each([
    ["is not valid YAML", 'name: "a\n'],
    ["cannot be loaded", "name: signature\n"],
    ["has a name that is not text", "name: 42\n"],
  ])("with a file that %s are a project error with its path", async (_, text) => {
    writeFiles(project, { "components/signature.component.yaml": text });
    const error = await failure();
    expect(error).toBeInstanceOf(ProjectError);
    expect(error).not.toBeInstanceOf(ProjectClashError);
    expect(error.message).toContain(componentFile("signature"));
  });
});

describe("the name of a project component", () => {
  async function expectError(message: string, template?: string, use?: KitUse[]) {
    const error = await failure(template, use);
    expect(error.message).toBe(message);
    expect(error).toBeInstanceOf(ProjectError);
    return error;
  }

  it("cannot be that of a component of base", async () => {
    const file = writeComponent("callout");
    const error = await expectError(
      `The project component 'callout' (${file}) has the name of a component of 'base'. Rename it, or redraw 'callout' in a project template.`,
    );
    expect(error).not.toBeInstanceOf(ProjectClashError);
  });

  it("cannot be that of a component of an active kit", async () => {
    const file = writeComponent("finding");
    const error = await expectError(
      `The project component 'finding' (${file}) has the name of a component of the active kit '@druckform/consulting-kit'. Give the kit a prefix, e.g. \`use: [{ kit: "@druckform/consulting-kit", prefix: kit2 }]\`, or delete the project component and redraw the kit's under \`overrides\` in a template.`,
      "base",
      [CONSULTING],
    );
    expect(error).toBeInstanceOf(ProjectClashError);
    await expect(resolve()).resolves.toBeDefined();
  });

  it.runIf(RUNS_KIT_CODE)(
    "can be that of a kit's component when the kit has a prefix",
    async () => {
      writeComponent("finding");
      const { components } = await resolve("base", [{ ...CONSULTING, prefix: "c" }]);
      expect(components.finding).not.toHaveProperty("kit");
      expect(components["c-finding"]?.kit).toBe("@druckform/consulting-kit");
    },
  );

  it("cannot be that of a kit's component with its prefix", async () => {
    writeComponent("c-finding");
    const error = await failure("base", [{ ...CONSULTING, prefix: "c" }]);
    expect(error).toBeInstanceOf(ProjectClashError);
    expect(error.message).toContain("Give the kit another prefix, e.g. `use: ");
  });

  it.each([
    ["as a file", "", { "components/terms.component.yaml": componentYaml("terms") }],
    [
      "with source",
      "components: { terms: { source: parts/t.component.yaml } }\n",
      { "parts/t.component.yaml": componentYaml("terms") },
    ],
    ["with extends", "components: { terms: { extends: base.callout } }\n", {}],
    ["with extends of itself", "components: { terms: { extends: terms } }\n", {}],
    ["as null", "components: { terms: null }\n", {}],
  ])("cannot be that of the template's component, %s", async (_, yaml, files) => {
    const file = writeComponent("terms");
    writeTemplate(yaml, files as Record<string, string>);
    const message = `The project component 'terms' (${file}) has the name of a component of the template 'acme'. Rename one of them.`;
    const error = await expectError(message, "acme");
    expect(error).not.toBeInstanceOf(ProjectClashError);
    // Also when another template extends it.
    writeFiles(project, { "templates/leaf/template.yaml": "name: leaf\nextends: acme\n" });
    await expectError(message, "leaf");
  });

  it.each(["block:table", "document", "include"])("cannot be %s", async (name) => {
    const file = writeComponent(name);
    const error = await expectError(
      `The project component '${name}' (${file}) uses a name that is reserved by druckform. Choose another name.`,
    );
    expect(error).not.toBeInstanceOf(ProjectClashError);
  });
});

describe("the reference type of a project component", () => {
  it("works in a reference", async () => {
    writeComponent("clause", "ref: clause\n");
    const resolved = await resolve();
    expect(resolved.refTypes).toContain("clause");
    expect(compose(resolved, "See :ref[A]{kind=clause}.")).toContain("\\ref{clause:A}");
  });

  it("cannot be one of druckform's own", async () => {
    const file = writeComponent("clause", "ref: fig\n");
    const error = await failure();
    expect(error.message).toBe(
      `The project component 'clause' (${file}) declares the reference type 'fig', which druckform uses itself. Choose another \`ref\`, e.g. the component's name.`,
    );
    expect(error).toBeInstanceOf(ProjectError);
    expect(error).not.toBeInstanceOf(ProjectClashError);
  });

  it.runIf(RUNS_KIT_CODE)("cannot be that of a kit without a prefix", async () => {
    const file = writeComponent("clause", "ref: finding\n");
    const error = await failure("base", [CONSULTING]);
    expect(error.message).toBe(
      `The project component 'clause' (${file}) declares the reference type 'finding', as does the active kit '@druckform/consulting-kit'. Give the kit a prefix, e.g. \`use: [{ kit: "@druckform/consulting-kit", prefix: kit2 }]\`, or choose another \`ref\` for the project component.`,
    );
    expect(error).toBeInstanceOf(ProjectClashError);

    const { refTypes } = await resolve("base", [{ ...CONSULTING, prefix: "c" }]);
    expect(refTypes).toEqual(expect.arrayContaining(["finding", "c-finding"]));
  });

  it("can be shared by two project components", async () => {
    writeComponent("clause", "ref: clause\n");
    writeComponent("term-clause", "ref: clause\n");
    expect((await resolve()).refTypes).toContain("clause");
  });
});
