import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findProjectFile, loadProject, ProjectError } from "../../src/project/project.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { writeFiles } from "../helpers/temp-kit.js";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-project-")));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const template = (name: string) => `name: ${name}\nextends: base\n`;

describe("findProjectFile", () => {
  it("returns the nearest druckform.yaml going up", () => {
    writeFiles(root, { "a/druckform.yaml": "", "a/b/druckform.yaml": "", "a/b/c/x.md": "" });
    expect(findProjectFile(path.join(root, "a/b/c"))).toBe(path.join(root, "a/b/druckform.yaml"));
  });

  it("skips a folder with that name", () => {
    writeFiles(root, { "a/druckform.yaml": "", "a/b/druckform.yaml/x": "", "a/b/c/x.md": "" });
    expect(findProjectFile(path.join(root, "a/b/c"))).toBe(path.join(root, "a/druckform.yaml"));
  });

  it("returns undefined without one", () => {
    // The temp folder sits below os.tmpdir(); a stray file there would be a false hit.
    writeFiles(root, { "a/b/x.md": "" });
    const found = findProjectFile(path.join(root, "a/b"));
    expect(found === undefined || !found.startsWith(root)).toBe(true);
  });
});

describe("loadProject", () => {
  const load = (text: string) => {
    writeFiles(root, { "p/druckform.yaml": text });
    return loadProject(path.join(root, "p/druckform.yaml"));
  };

  it("reads permissions, none by default", () => {
    expect(load("permissions: { readProject: true }\n").permissions).toMatchObject({
      readProject: true,
      network: false,
    });
    expect(load("template: x\n").permissions).toEqual({
      network: false,
      readProject: false,
      writeProject: false,
      programs: false,
      env: [],
    });
    expect(() => load("permissions: { net: true }\n")).toThrow(ProjectError);
  });
  const file = () => path.join(root, "p/druckform.yaml");

  it("reads kits, empty by default", () => {
    expect(load("template: x\n").kits).toEqual([]);
    const kits = load('kits: { "@a/b-kit": "^1.0.0", "k": "file:./k.tgz" }\n').kits;
    expect(kits[0]?.name).toBe("@a/b-kit");
    expect(kits[1]?.source).toEqual({ kind: "tgz", path: path.join(root, "p/k.tgz") });
    expect(() => load("kits: 3\n")).toThrow(/'kits'/);
    expect(() => load("kits: 3\n")).toThrow(ProjectError);
  });

  it("accepts an empty file", () => {
    expect(load("")).toEqual({
      dir: path.join(root, "p"),
      file: file(),
      permissions: NO_PERMISSIONS,
      kits: [],
    });
  });

  it("reads template and style, relative to the file", () => {
    expect(load("template: acme\nstyle: ../brand.yaml\n")).toEqual({
      dir: path.join(root, "p"),
      file: file(),
      permissions: NO_PERMISSIONS,
      kits: [],
      template: "acme",
      stylePath: path.join(root, "brand.yaml"),
    });
  });

  it("treats null values as absent", () => {
    expect(load("template:\nstyle:\n")).toEqual({
      dir: path.join(root, "p"),
      file: file(),
      permissions: NO_PERMISSIONS,
      kits: [],
    });
  });

  it.each([
    ["mounts: {}", "unknown key 'mounts'. Allowed: 'template', 'style', 'permissions', 'kits'."],
    ["template: [a]", "'template' must be the name of a template."],
    ["style: 3", "'style' must be the path of a style file."],
  ])("rejects %s", (text, message) => {
    const err = (() => {
      try {
        load(text);
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ProjectError);
    expect((err as Error).message).toBe(`${file()}: ${message}`);
  });

  it("rejects a file that is not a map", () => {
    expect(() => load("- a")).toThrow(
      new ProjectError(`${file()} must contain keys such as \`template: report\`.`),
    );
  });

  it("rejects invalid YAML", () => {
    expect(() => load('template: "a')).toThrow(ProjectError);
    expect(() => load('template: "a')).toThrow(`${file()} is not valid YAML: `);
  });

  it("names a file that cannot be read", () => {
    // A folder fails for every user, also for root, who ignores permissions.
    expect(() => loadProject(root)).toThrow(ProjectError);
    expect(() => loadProject(root)).toThrow(`${root} cannot be read: `);
  });
});

describe("loadCatalog with a project", () => {
  // The developer's own templates must not take part.
  beforeEach(() => {
    Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  });

  const project = () => path.join(root, "project");

  it("loads the project's templates as user templates", () => {
    writeFiles(root, {
      "project/druckform.yaml": "",
      "project/templates/acme/template.yaml": template("acme"),
    });
    const catalog = loadCatalog({ projectFrom: path.join(project(), "2026"), kitDirs: [] });
    expect(catalog.project?.dir).toBe(project());
    expect(catalog.templates.get("acme")).toMatchObject({
      origin: "user",
      dir: path.join(project(), "templates/acme"),
    });
  });

  it("lets the project win over another templates folder for equal names", () => {
    writeFiles(root, {
      "project/druckform.yaml": "",
      "project/templates/acme/template.yaml": template("acme"),
      "env/acme/template.yaml": template("acme"),
      "env/other/template.yaml": template("other"),
    });
    const catalog = loadCatalog({
      userTemplatesDir: path.join(root, "env"),
      projectFrom: project(),
      kitDirs: [],
    });
    expect(catalog.templates.get("acme")?.dir).toBe(path.join(project(), "templates/acme"));
    expect(catalog.templates.get("other")?.dir).toBe(path.join(root, "env/other"));
  });

  it("rejects a file in place of the templates folder", () => {
    writeFiles(root, { "project/druckform.yaml": "", "project/templates": "" });
    expect(() => loadCatalog({ projectFrom: project(), kitDirs: [] })).toThrow(
      new ProjectError(`${path.join(project(), "templates")} is a file, but must be a folder.`),
    );
  });

  it("has no project without projectFrom", () => {
    expect(loadCatalog({ kitDirs: [] }).project).toBeUndefined();
  });
});
