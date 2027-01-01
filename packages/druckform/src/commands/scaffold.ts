import fs from "node:fs";
import path from "node:path";
import { findProjectFile, loadProject, type Project, projectFolder } from "../project/project.js";
import { isBaseComponent } from "../template/catalog.js";
import { assertNotBase } from "../template/loader.js";

function projectAround(cwd: string): Project | undefined {
  const file = findProjectFile(cwd);
  return file === undefined ? undefined : loadProject(file);
}

/** Where templates are: the project's folder, else `templates/` in `cwd` (a kit's folder). */
function templatesDir(project: Project | undefined, cwd: string): string {
  if (project) return projectFolder(project, "templates");
  return path.resolve(cwd, "templates");
}

/** `cwd`: where to look for the project; default is the current folder. */
export function newTemplate(opts: { name: string; extends?: string; cwd?: string }): {
  dir: string;
  file: string;
} {
  const cwd = opts.cwd ?? process.cwd();
  const project = projectAround(cwd);
  if (!project) {
    throw new Error(
      "druck new template writes into a project's templates/ folder, and there is no druckform.yaml here. Run it in a project, or create a kit with druck kit new <name> and put the template into its templates/ folder.",
    );
  }
  const dir = path.join(projectFolder(project, "templates"), opts.name);
  assertNotBase(opts.name, dir);
  fs.mkdirSync(path.join(dir, "components"), { recursive: true });
  const file = path.join(dir, "template.yaml");
  if (fs.existsSync(file)) throw new Error(`Template already exists: ${file}`);
  fs.writeFileSync(file, templateYamlText(opts.name, opts.extends ?? "base"), "utf8");
  return { dir, file };
}

/** The text of a new `template.yaml`. */
export function templateYamlText(name: string, extendsName: string): string {
  return `name: ${name}\ndescription: "TODO: describe ${name}"\nextends: ${extendsName}\ncomponents: {}\n`;
}

/** The text of a new TypeScript component. */
export function tsComponentText(name: string, acceptsChildren: boolean): string {
  const childrenLine = acceptsChildren ? "body\\n" : "";
  const renderBody = acceptsChildren ? "children" : '""';
  return `import type { BlockElement, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "${name}",
  description: "TODO: describe ${name}",
  acceptsChildren: ${acceptsChildren},
  example: ":::${name}{}\\n${childrenLine}:::",
};

export function render(
  _params: unknown,
  children: string,
  _ctx: RenderCtx,
  _element?: BlockElement,
): string {
  // TODO: emit LaTeX. \`children\` is pre-rendered (raw); escapeTeX any user strings.
  return ${renderBody};
}
`;
}

function yamlTemplate(name: string, acceptsChildren: boolean): string {
  const emitsBody = acceptsChildren ? "{{children}}" : "% TODO: emit LaTeX";
  return `name: ${name}
description: "TODO: describe ${name}"
params: {}
slots:
  children: ${acceptsChildren}
emits: |
  ${emitsBody}
`;
}

function colocatedTestContent(template: string, name: string, ext: string): string {
  return `import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderComponent } from "../helpers/render-component.js";

const FILE = path.resolve(import.meta.dirname, "../../templates/${template}/components/${name}.${ext}");

describe("${name}", () => {
  it("renders", async () => {
    const out = await renderComponent(FILE, {}, { children: "BODY" });
    expect(typeof out).toBe("string");
  });
});
`;
}

const RESERVED_COMPONENT_NAMES = new Set(["document"]);

/** Without `template`, the component goes to the project's own components. */
export function newComponent(opts: {
  template?: string;
  name: string;
  kind: "ts" | "yaml";
  acceptsChildren: boolean;
  cwd?: string;
}): { file: string; test?: string } {
  if (opts.name.startsWith("block:")) {
    throw new Error(
      `Component name '${opts.name}' uses the reserved 'block:' prefix. These are built-in GFM block components and cannot be user-scaffolded.`,
    );
  }
  if (RESERVED_COMPONENT_NAMES.has(opts.name)) {
    throw new Error(`Component name '${opts.name}' is reserved and cannot be user-scaffolded.`);
  }
  const { template } = opts;
  const cwd = opts.cwd ?? process.cwd();
  const project = projectAround(cwd);
  let compDir: string;
  if (template) {
    const tplDir = path.join(templatesDir(project, cwd), template);
    if (!fs.existsSync(path.join(tplDir, "template.yaml"))) {
      throw new Error(
        `Template '${template}' not found at ${tplDir} (run: druck new template --name ${template})`,
      );
    }
    compDir = path.join(tplDir, "components");
  } else if (project) {
    if (isBaseComponent(opts.name)) {
      throw new Error(
        `'${opts.name}' is a component of 'base'. Choose another name, or redraw it in a project template with --template.`,
      );
    }
    compDir = projectFolder(project, "components");
  } else {
    throw new Error("--template is required outside a project (a folder with a druckform.yaml).");
  }
  fs.mkdirSync(compDir, { recursive: true });
  const ext = opts.kind === "ts" ? "ts" : "component.yaml";
  const file = path.join(compDir, `${opts.name}.${ext}`);
  if (fs.existsSync(file)) throw new Error(`Component already exists: ${file}`);
  fs.writeFileSync(
    file,
    opts.kind === "ts"
      ? tsComponentText(opts.name, opts.acceptsChildren)
      : yamlTemplate(opts.name, opts.acceptsChildren),
    "utf8",
  );

  // Colocated starter test only when scaffolding inside this repo's bundled templates.
  const repoTemplates = path.resolve(import.meta.dirname, "../../templates");
  let test: string | undefined;
  if (template && path.resolve(compDir).startsWith(repoTemplates + path.sep)) {
    test = path.resolve(import.meta.dirname, `../../tests/unit/scaffold-${opts.name}.test.ts`);
    fs.writeFileSync(test, colocatedTestContent(template, opts.name, ext), "utf8");
  }
  return test ? { file, test } : { file };
}
