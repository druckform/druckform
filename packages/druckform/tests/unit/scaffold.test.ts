import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newComponent, newTemplate } from "../../src/commands/scaffold.js";
import { renderComponent } from "../helpers/render-component.js";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "df-scaffold-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("scaffolding", () => {
  // A project of its own, so `root` stays a folder outside every project.
  let cwd: string;
  beforeEach(() => {
    cwd = path.join(root, "p");
    fs.mkdirSync(cwd);
    fs.writeFileSync(path.join(cwd, "druckform.yaml"), "");
  });

  it("new template creates template.yaml + components dir", () => {
    const { dir, file } = newTemplate({ name: "acme", extends: "base", cwd });
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.existsSync(path.join(dir, "components"))).toBe(true);
    expect(fs.readFileSync(file, "utf8")).toContain("extends: base");
  });

  it("new template rejects the name of the built-in template before writing anything", () => {
    const templates = path.join(cwd, "templates");
    expect(() => newTemplate({ name: "base", cwd })).toThrow(
      `Template name 'base' in ${path.join(templates, "base")}: 'base' is the built-in template; choose another name.`,
    );
    expect(fs.existsSync(templates)).toBe(false);
  });

  it("new component (ts) emits a loadable, renderable component", async () => {
    newTemplate({ name: "acme", extends: "base", cwd });
    const { file } = newComponent({
      template: "acme",
      cwd,
      name: "banner",
      kind: "ts",
      acceptsChildren: true,
    });
    expect(fs.existsSync(file)).toBe(true);
    // the emitted file loads and renders (children passthrough by default)
    const out = await renderComponent(file, {}, { children: "BODY" });
    expect(out).toContain("BODY");
  });

  it("new component (yaml) emits a parseable declarative component", async () => {
    newTemplate({ name: "acme", cwd });
    const { file } = newComponent({
      template: "acme",
      cwd,
      name: "note",
      kind: "yaml",
      acceptsChildren: true,
    });
    const out = await renderComponent(file, {}, { children: "X" });
    expect(out).toContain("X");
  });
});

describe("scaffolding in a project", () => {
  let project: string;
  let cwd: string;
  beforeEach(() => {
    project = path.join(root, "project");
    cwd = path.join(project, "2026/q1");
    fs.mkdirSync(cwd, { recursive: true });
    fs.writeFileSync(path.join(project, "druckform.yaml"), "");
  });
  const signature = { name: "signature", acceptsChildren: true };

  it("new template writes to the project's templates", () => {
    const { file } = newTemplate({ name: "acme", cwd });
    expect(file).toBe(path.join(project, "templates/acme/template.yaml"));
    expect(fs.existsSync(file)).toBe(true);
    expect(() => newTemplate({ name: "acme", cwd })).toThrow("Template already exists");
    expect(() => newTemplate({ name: "base", cwd })).toThrow("'base' is the built-in template");
  });

  it.each([
    ["ts", "components/signature.ts"],
    ["yaml", "components/signature.component.yaml"],
  ] as const)("new component (%s) writes to the project's components", async (kind, expected) => {
    const created = newComponent({ ...signature, kind, cwd });
    expect(created).toEqual({ file: path.join(project, expected) });
    expect(await renderComponent(created.file, {}, { children: "BODY" })).toContain("BODY");
    expect(() => newComponent({ ...signature, kind, cwd })).toThrow("Component already exists");
  });

  // With an entry in template.yaml, an alias, and only a file.
  it.each(["callout", "note", "chart"])("new component refuses the name %s of base", (name) => {
    expect(() => newComponent({ name, acceptsChildren: true, kind: "yaml", cwd })).toThrow(
      `'${name}' is a component of 'base'. Choose another name, or redraw it in a project template with --template.`,
    );
    expect(fs.existsSync(path.join(project, "components"))).toBe(false);
  });

  it("new component redraws a component of base in a project template", () => {
    newTemplate({ name: "acme", cwd });
    const redrawn = { name: "callout", acceptsChildren: true, kind: "ts", cwd } as const;
    const { file } = newComponent({ ...redrawn, template: "acme" });
    expect(file).toBe(path.join(project, "templates/acme/components/callout.ts"));
  });

  it("new component writes to the project template it names", () => {
    newTemplate({ name: "acme", cwd });
    const { file } = newComponent({ ...signature, template: "acme", kind: "ts", cwd });
    expect(file).toBe(path.join(project, "templates/acme/components/signature.ts"));
    expect(fs.existsSync(path.join(project, "components"))).toBe(false);
  });

  it("reports an invalid druckform.yaml", () => {
    fs.writeFileSync(path.join(project, "druckform.yaml"), "mounts: {}");
    expect(() => newTemplate({ name: "acme", cwd })).toThrow("unknown key 'mounts'");
    expect(() => newComponent({ ...signature, kind: "ts", cwd })).toThrow("unknown key 'mounts'");
  });

  it("does not read the project's style", () => {
    fs.writeFileSync(path.join(project, "druckform.yaml"), "style: missing.yaml");
    expect(fs.existsSync(newTemplate({ name: "acme", cwd }).file)).toBe(true);
  });

  it("new component needs a template outside a project", () => {
    expect(() => newComponent({ ...signature, kind: "ts", cwd: root })).toThrow(
      "--template is required outside a project (a folder with a druckform.yaml).",
    );
  });

  it("new template fails outside a project and points to a kit", () => {
    expect(() => newTemplate({ name: "acme", cwd: root })).toThrow("druck kit new <name>");
    expect(fs.existsSync(path.join(root, "templates"))).toBe(false);
  });

  it("new component writes to ./templates outside a project, as in a kit's folder", () => {
    fs.mkdirSync(path.join(root, "templates/acme"), { recursive: true });
    fs.writeFileSync(path.join(root, "templates/acme/template.yaml"), "name: acme\n");
    const { file } = newComponent({ ...signature, template: "acme", kind: "ts", cwd: root });
    expect(file).toBe(path.join(root, "templates/acme/components/signature.ts"));
  });
});
