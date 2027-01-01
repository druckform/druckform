import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KitEntry } from "../../src/kit/loader.js";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import type { Project } from "../../src/project/project.js";
import { ApprovalError, storeApproval } from "../../src/sandbox/approvals.js";
import { type OwnerContext, ownerOf } from "../../src/sandbox/owners.js";
import { ALL_PERMISSIONS, NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import { SandboxError } from "../../src/sandbox/process.js";
import { Sandbox } from "../../src/sandbox/sandbox.js";
import type { RenderCtx } from "../../src/sdk/types.js";
import { BUNDLED_TEMPLATES_DIR } from "../../src/template/catalog.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { testCtx } from "../helpers/render-component.js";

let root: string;
let project: Project;
let kit: KitEntry;
let userDir: string;
let ctx: OwnerContext;
const sandboxes: Sandbox[] = [];

const write = (file: string, body: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sandbox-owners-")));
  const dir = path.join(root, "project");
  project = {
    dir,
    file: write(path.join(dir, "druckform.yaml"), "permissions: { readProject: true }\n"),
    permissions: { ...NO_PERMISSIONS, env: [], readProject: true },
  };
  fs.mkdirSync(path.join(dir, "components"), { recursive: true });
  fs.mkdirSync(path.join(dir, "templates", "t"), { recursive: true });
  kit = {
    name: "@acme/x-kit",
    dir: path.join(root, "kits", "x"),
    permissions: { ...NO_PERMISSIONS, env: ["X_TOKEN"], network: true },
    config: {},
    templates: new Map(),
  };
  fs.mkdirSync(path.join(kit.dir, "components"), { recursive: true });
  userDir = path.join(root, "user");
  fs.mkdirSync(path.join(userDir, "u", "components"), { recursive: true });
  ctx = { bundledDirs: [BUNDLED_TEMPLATES_DIR], project, userTemplatesDir: userDir, kits: [kit] };
});
afterEach(() => {
  for (const s of sandboxes.splice(0)) s.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("ownerOf", () => {
  it("trusts bundled templates", () => {
    const templateDir = path.join(BUNDLED_TEMPLATES_DIR, "base");
    const sourcePath = path.join(templateDir, "components", "callout.ts");
    expect(ownerOf({ sourcePath, templateDir }, ctx)).toEqual({ kind: "trusted" });
  });

  it("finds a kit by its folder", () => {
    const sourcePath = path.join(kit.dir, "components", "c.ts");
    expect(ownerOf({ sourcePath, templateDir: kit.dir }, ctx)).toEqual({
      kind: "kit",
      kit,
      dir: kit.dir,
    });
    // A template of the kit.
    const templateDir = path.join(kit.dir, "templates", "t");
    const own = path.join(templateDir, "components", "c.ts");
    expect(ownerOf({ sourcePath: own, templateDir }, ctx)).toMatchObject({ kind: "kit" });
  });

  it("finds the project for its components and its templates", () => {
    const component = path.join(project.dir, "components", "c.ts");
    expect(ownerOf({ sourcePath: component, templateDir: project.dir }, ctx)).toEqual({
      kind: "project",
      project,
    });
    const templateDir = path.join(project.dir, "templates", "t");
    // A project template may use a file of the project's components/.
    expect(ownerOf({ sourcePath: component, templateDir }, ctx)).toEqual({
      kind: "project",
      project,
    });
  });

  it("finds the templates folder", () => {
    const templateDir = path.join(userDir, "u");
    const sourcePath = path.join(templateDir, "components", "c.ts");
    expect(ownerOf({ sourcePath, templateDir }, ctx)).toEqual({ kind: "user", dir: userDir });
  });

  it("gives a kit's own components to the kit when the kit folder is also the project folder", () => {
    const both: Project = { ...project, dir: kit.dir, file: path.join(kit.dir, "druckform.yaml") };
    const shared = { ...ctx, project: both };
    const sourcePath = path.join(kit.dir, "components", "c.ts");
    const sourceKit = { name: kit.name };
    expect(ownerOf({ sourcePath, templateDir: kit.dir, sourceKit }, shared)).toEqual({
      kind: "kit",
      kit,
      dir: kit.dir,
    });
    // The project's own components stay the project's.
    expect(ownerOf({ sourcePath, templateDir: kit.dir }, shared)).toEqual({
      kind: "project",
      project: both,
    });
    const templateDir = path.join(kit.dir, "templates", "t");
    expect(ownerOf({ sourcePath, templateDir }, shared)).toMatchObject({ kind: "project" });
  });

  it("refuses a source outside the owner's folder", () => {
    const templateDir = path.join(userDir, "u");
    const sourcePath = path.join(project.dir, "components", "c.ts");
    expect(() => ownerOf({ sourcePath, templateDir }, ctx)).toThrow(SandboxError);
    expect(() => ownerOf({ sourcePath, templateDir }, ctx)).toThrow(
      `${sourcePath} is outside ${userDir}; a component's source must lie in the folder of the template or project that names it.`,
    );
    // The project's own folder is not its owner folder: only components/ and templates/ are.
    const loose = path.join(project.dir, "c.ts");
    expect(() => ownerOf({ sourcePath: loose, templateDir: project.dir }, ctx)).toThrow(
      `${loose} is outside ${path.join(project.dir, "components")}`,
    );
  });
});

/** A component whose description is the pid of the process it is loaded in. */
const PID = `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "p", description: String(process.pid), acceptsChildren: false };
export function render(_p, _c, ctx) { return JSON.stringify(ctx.permissions); }
`;

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("Sandbox", () => {
  it("runs a project's and a user's code in one process each; close kills every child", async () => {
    const sandbox = new Sandbox({ ...ctx, mode: "none" });
    sandboxes.push(sandbox);
    const a = write(path.join(project.dir, "components", "a.ts"), PID);
    const b = write(path.join(project.dir, "components", "b.ts"), PID);
    const u = write(path.join(userDir, "u", "components", "u.ts"), PID);
    const defA = await sandbox.load({ sourcePath: a, templateDir: project.dir });
    const defB = await sandbox.load({ sourcePath: b, templateDir: project.dir });
    const defU = await sandbox.load({ sourcePath: u, templateDir: path.join(userDir, "u") });
    const pids = [defA, defB, defU].map((d) => Number(d.meta.description));
    expect(pids[0]).not.toBe(process.pid);
    expect(pids[0]).toBe(pids[1]);
    expect(pids[2]).not.toBe(pids[0]);
    expect(pids.every(alive)).toBe(true);
    sandbox.close();
    expect(pids.some(alive)).toBe(false);
  });

  it("refuses to start the project's process with permissions that are not approved", async () => {
    const home = path.join(root, "home");
    // Code the approval check before the command did not see: in a template, outside components/.
    const src = write(path.join(project.dir, "templates", "t", "lib", "a.ts"), PID);
    const entry = { sourcePath: src, templateDir: path.join(project.dir, "templates", "t") };
    const granted = new Sandbox({ ...ctx, mode: "granted", home });
    const none = new Sandbox({ ...ctx, mode: "none", home });
    sandboxes.push(granted, none);
    const err = await granted.load(entry).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApprovalError);
    expect((err as Error).message).toContain("`druck approve`");
    // Without permissions nothing needs approving.
    const def = await none.load(entry);
    expect(JSON.parse(def.render({}, "", testCtx(), undefined))).toEqual(NO_PERMISSIONS);
    // A project that asks for nothing needs no approval either.
    const plain = new Sandbox({
      ...ctx,
      project: { ...project, permissions: { ...NO_PERMISSIONS, env: [] } },
      mode: "granted",
      home,
    });
    sandboxes.push(plain);
    expect(JSON.parse((await plain.load(entry)).render({}, "", testCtx(), undefined))).toEqual(
      NO_PERMISSIONS,
    );
    // Once approved, the process starts with them.
    storeApproval(project.dir, project.permissions, home);
    const approved = new Sandbox({ ...ctx, mode: "granted", home });
    sandboxes.push(approved);
    expect(JSON.parse((await approved.load(entry)).render({}, "", testCtx(), undefined))).toEqual(
      project.permissions,
    );
  });

  it("gives each owner its permissions in mode 'granted' and none in mode 'none'", async () => {
    const src = write(path.join(project.dir, "components", "a.ts"), PID);
    const u = write(path.join(userDir, "u", "components", "u.ts"), PID);
    const home = path.join(root, "home");
    storeApproval(project.dir, project.permissions, home);
    const granted = new Sandbox({ ...ctx, mode: "granted", home });
    const none = new Sandbox({ ...ctx, mode: "none" });
    sandboxes.push(granted, none);
    const render = async (s: Sandbox, sourcePath: string, templateDir: string) =>
      JSON.parse(
        (await s.load({ sourcePath, templateDir })).render({}, "", testCtx(), undefined),
      ) as unknown;
    expect(await render(granted, src, project.dir)).toEqual(project.permissions);
    expect(await render(none, src, project.dir)).toEqual(NO_PERMISSIONS);
    // Nothing can be declared for the templates folder.
    expect(await render(granted, u, path.join(userDir, "u"))).toEqual(NO_PERMISSIONS);
  });

  it("keeps the project and a templates folder in the same folder apart", async () => {
    const home = path.join(root, "home");
    storeApproval(project.dir, project.permissions, home);
    const sandbox = new Sandbox({ ...ctx, userTemplatesDir: project.dir, mode: "granted", home });
    sandboxes.push(sandbox);
    const own = write(path.join(project.dir, "components", "a.ts"), PID);
    const templateDir = path.join(project.dir, "x");
    const other = write(path.join(templateDir, "components", "u.ts"), PID);
    const defProject = await sandbox.load({ sourcePath: own, templateDir: project.dir });
    const defUser = await sandbox.load({ sourcePath: other, templateDir });
    expect(defUser.meta.description).not.toBe(defProject.meta.description);
    const permissionsOf = (def: typeof defUser) =>
      JSON.parse(def.render({}, "", testCtx(), undefined)) as unknown;
    expect(permissionsOf(defProject)).toEqual(project.permissions);
    expect(permissionsOf(defUser)).toEqual(NO_PERMISSIONS);
  });

  it("loads YAML components and bundled code in this process", async () => {
    const sandbox = new Sandbox({ ...ctx, mode: "none" });
    sandboxes.push(sandbox);
    const yaml = write(
      path.join(userDir, "u", "components", "y.component.yaml"),
      "name: y\ndescription: yaml\nform: leaf\nparams: {}\nemits: Y\n",
    );
    const def = await sandbox.load({ sourcePath: yaml, templateDir: path.join(userDir, "u") });
    expect(def.render({}, "", testCtx(), undefined)).toBe("Y");
    const templateDir = path.join(BUNDLED_TEMPLATES_DIR, "base");
    const callout = await sandbox.load({
      sourcePath: path.join(templateDir, "components", "callout.ts"),
      templateDir,
    });
    expect(callout.meta.name).toBe("callout");
  });
});

describe("ctx.permissions", () => {
  it("is every permission for a bundled component rendered through the composer", async () => {
    const template = await resolveTemplate("base", loadAllTemplates(BUNDLED_TEMPLATES_DIR));
    const callout = template.components.callout;
    if (!callout) throw new Error("no callout");
    const seen: RenderCtx[] = [];
    const render = callout.def.render;
    callout.def = {
      ...callout.def,
      render: (p, c, ctx, el) => {
        seen.push(ctx);
        return render(p, c, ctx, el);
      },
    };
    const doc = parseMarkdownString('---\ntitle: T\n---\n\n:::callout{title="x"}\nBody\n:::\n');
    composeDocument(
      doc,
      template,
      { $schema: "style-v1", tokens: template.style?.tokens ?? {} },
      new Map(),
      root,
    );
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]?.permissions).toEqual(ALL_PERMISSIONS);
  });
});
