import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Renders read the composed LaTeX instead of compiling it.
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn(() => ({ ok: true, log: "" })),
}));

import { c as createTar } from "tar";
import { componentsCommand } from "../../src/commands/components.js";
import { renderCommand } from "../../src/commands/render.js";
import { integrityOf } from "../../src/kit/install/cache.js";
import { kitAdd } from "../../src/kit/install/commands.js";
import { installedKits, localKitWarning } from "../../src/kit/install/installed.js";
import { findKit } from "../../src/kit/loader.js";
import { loadProject } from "../../src/project/project.js";
import type { Asker } from "../../src/sandbox/approvals.js";
import { ownerOf } from "../../src/sandbox/owners.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import type { ComponentsContract, RenderContract } from "../../src/sdk/types.js";
import {
  BUNDLED_KITS_DIR,
  BUNDLED_TEMPLATES_DIR,
  loadCatalog,
} from "../../src/template/catalog.js";
import { installedKitProject, kitPackageJson, makeWritable } from "../helpers/installed-kit.js";
import { run } from "../helpers/run-command.js";
import { componentYaml, writeFiles } from "../helpers/temp-kit.js";

const BOX = "@acme/box-kit";
const LOCAL = /installed from outside druckform/;

let root: string;
let proj: string;
let kp: ReturnType<typeof installedKitProject>;

beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  Reflect.deleteProperty(process.env, "DRUCKFORM_LATEX_CONTAINMENT");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-installed-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
  proj = path.join(root, "proj");
  fs.mkdirSync(proj, { recursive: true });
  kp = installedKitProject(root, proj);
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  Reflect.deleteProperty(process.env, "DRUCKFORM_LATEX_CONTAINMENT");
  makeWritable(root);
  fs.rmSync(root, { recursive: true, force: true });
});

const BOX_FILES = { "components/box.component.yaml": componentYaml("box") };
const notInstalled = (name: string) =>
  `Kit '${name}' is listed in ${path.join(proj, "druckform.yaml")} but not installed. Run druck kit install.`;

const components = (use: string) =>
  run<ComponentsContract>(() => componentsCommand("base", true, { use, cwd: proj }));

function writeDoc(frontmatter: string, body: string): string {
  const file = path.join(proj, "doc.md");
  fs.writeFileSync(file, `---\n${frontmatter}\n---\n\n${body}\n`);
  return file;
}

const render = (file: string) =>
  run<RenderContract>(() =>
    renderCommand(undefined, undefined, file, proj, path.join(root, "out.pdf"), true),
  );

describe("installed kits", () => {
  it("a .tgz kit in the cache provides its components", async () => {
    kp.installTgz(BOX, BOX_FILES);
    const { out, code } = await components(BOX);
    expect(code).toBe(0);
    expect(out.components.find((c) => c.name === "box")?.kit).toBe(BOX);
  });

  it("a deleted cache folder is not installed", async () => {
    const { dir } = kp.installTgz(BOX, BOX_FILES);
    makeWritable(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    const { out, code } = await components(BOX);
    expect(code).toBe(1);
    expect(out.error?.summary).toBe(notInstalled(BOX));
  });

  it("a cached file changed after install is not used (Review Focus 4)", async () => {
    const { dir } = kp.installTgz(BOX, BOX_FILES);
    const file = path.join(dir, "components", "box.component.yaml");
    fs.chmodSync(file, 0o644);
    fs.appendFileSync(file, "# changed\n");
    const { out, code } = await components(BOX);
    expect(code).toBe(1);
    expect(out.error?.summary).toBe(notInstalled(BOX));
  });

  it("a kit cached for one origin is not installed for another", () => {
    // A repo stores its own .tgz under a kit's name, then lists that name from npm with the
    // same version and checksum, hoping an npm approval covers it.
    const { tgz } = kp.installTgz(BOX, BOX_FILES);
    kp.declared.length = 0;
    kp.declared.push(`  "${BOX}": "^1.0.0"`);
    kp.locked.set(BOX, {
      name: BOX,
      version: "1.0.0",
      resolved: `npm:${BOX}@1.0.0`,
      registry: "https://registry.npmjs.org/",
      integrity: integrityOf(tgz),
      permissions: NO_PERMISSIONS,
    });
    kp.writeProject();
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(notInstalled(BOX));
  });

  it("a cached kit whose origin file names another origin is not installed", () => {
    const { dir } = kp.installTgz(BOX, BOX_FILES);
    const file = path.join(dir, ".druckform-origin");
    fs.chmodSync(file, 0o644);
    const origin = fs.readFileSync(file, "utf8");
    // Same length, so only the origin check (not the size check) can notice.
    fs.writeFileSync(file, `${origin.slice(0, -1)}x`);
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(notInstalled(BOX));
  });

  it("a kit missing from the lockfile is not installed", () => {
    kp.installTgz(BOX, BOX_FILES);
    kp.locked.clear();
    kp.writeProject();
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(notInstalled(BOX));
  });

  it("an installed kit is not visible when the project does not list it", () => {
    kp.installTgz(BOX, BOX_FILES);
    kp.declared.length = 0;
    kp.locked.clear();
    kp.writeProject();
    expect(loadCatalog({ projectFrom: proj }).kits.has(BOX)).toBe(false);
  });

  it("records where the kit came from", () => {
    const { tgz } = kp.installTgz(BOX, BOX_FILES, { alias: "brand" });
    const kit = loadCatalog({ projectFrom: proj }).kits.get(BOX);
    expect(kit?.install).toEqual({
      origin: `file:${fs.realpathSync(tgz)}`,
      source: "tgz",
      spec: `file:./vendor/${path.basename(tgz)}`,
      alias: "brand",
      hasCode: false,
    });
  });

  it("a code component named by kit.yaml outside components/ counts as code", () => {
    kp.installTgz(BOX, {
      "kit.yaml": "components:\n  pad: { source: lib/pad.ts }\n",
      "lib/pad.ts": 'export default { meta: { name: "pad" } };\n',
    });
    expect(loadCatalog({ projectFrom: proj }).kits.get(BOX)?.install?.hasCode).toBe(true);
  });

  it("the alias names the kit's templates", () => {
    kp.installTgz(
      BOX,
      {
        ...BOX_FILES,
        "templates/default/template.yaml": "name: box\nextends: base\ndescription: Box\n",
        "templates/memo/template.yaml": "name: memo\nextends: base\ndescription: Memo\n",
      },
      { alias: "brand" },
    );
    const { templates } = loadCatalog({ projectFrom: proj });
    expect(templates.get("brand")).toBe(templates.get(BOX));
    expect(templates.get("brand/memo")).toBe(templates.get(`${BOX}/memo`));
  });

  it("a document selects an installed kit's template by its alias", async () => {
    kp.installTgz(
      BOX,
      {
        ...BOX_FILES,
        "templates/default/template.yaml": "name: box\nextends: base\ndescription: Box\n",
      },
      { alias: "brand" },
    );
    const { out, code } = await render(writeDoc("template: brand", "Text"));
    expect(code).toBe(0);
    expect(out.warnings?.filter((w) => LOCAL.test(w.message))).toHaveLength(1);
  });

  it("findKit resolves the alias", () => {
    kp.installTgz(BOX, BOX_FILES, { alias: "brand" });
    expect(findKit("brand", loadCatalog({ projectFrom: proj }).kits)?.name).toBe(BOX);
  });

  it("an installed kit is a kit owner, never trusted", () => {
    const { dir } = kp.installTgz(BOX, BOX_FILES);
    const catalog = loadCatalog({ projectFrom: proj });
    const owner = ownerOf(
      {
        sourcePath: path.join(dir, "components", "box.component.yaml"),
        templateDir: dir,
        sourceKit: { name: BOX },
      },
      { bundledDirs: [BUNDLED_TEMPLATES_DIR, BUNDLED_KITS_DIR], kits: [...catalog.kits.values()] },
    );
    expect(owner.kind).toBe("kit");
  });

  it("an installed kit with a bundled kit's name replaces it, with a warning", () => {
    const { dir } = kp.installTgz("@druckform/consulting-kit", BOX_FILES);
    const kit = loadCatalog({ projectFrom: proj }).kits.get("@druckform/consulting-kit");
    expect(kit?.dir).toBe(dir);
    expect(kit?.warnings).toContain(
      "The installed kit '@druckform/consulting-kit' replaces the kit bundled with druckform.",
    );
  });

  it("a kit made for another druckform is an error", () => {
    kp.installTgz(BOX, BOX_FILES, { versions: ["99.0"] });
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(/supports druckform 99\.0/);
  });

  it("installed kits' templates join the catalog", () => {
    kp.installTgz(BOX, {
      ...BOX_FILES,
      "templates/default/template.yaml": "name: box\nextends: base\ndescription: Box\n",
    });
    expect(loadCatalog({ projectFrom: proj }).templates.has(BOX)).toBe(true);
  });

  it("the user-wide list applies outside a project", () => {
    const home = process.env.DRUCKFORM_HOME as string;
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, "kits.yaml"), `kits:\n  "${BOX}": "^1.0.0"\n`);
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
    expect(() => loadCatalog({ projectFrom: elsewhere })).toThrow(
      `Kit '${BOX}' is listed in ${path.join(home, "kits.yaml")} but not installed. Run druck kit install.`,
    );
  });
});

describe("folder kits", () => {
  it("are read in place on every load", () => {
    const dir = kp.installFolder("@me/draft-kit", {
      ...BOX_FILES,
      "templates/default/template.yaml": "name: draft\nextends: base\ndescription: First\n",
    });
    const first = loadCatalog({ projectFrom: proj }).kits.get("@me/draft-kit");
    expect(first?.dir).toBe(fs.realpathSync(dir));
    expect(first?.install?.source).toBe("folder");
    expect(first?.install?.origin).toBe(`file:${fs.realpathSync(dir)}`);
    writeFiles(dir, {
      "templates/default/template.yaml": "name: draft\nextends: base\ndescription: Second\n",
    });
    const again = loadCatalog({ projectFrom: proj }).templates.get("@me/draft-kit");
    expect(again?.config.description).toBe("Second");
  });

  it("a missing folder is not installed", () => {
    const dir = kp.installFolder("@me/draft-kit", BOX_FILES);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(notInstalled("@me/draft-kit"));
  });

  it("a folder holding another kit is an error naming both", () => {
    const dir = kp.installFolder("@me/draft-kit", BOX_FILES);
    fs.writeFileSync(path.join(dir, "package.json"), kitPackageJson("@me/other-kit"));
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(
      `Kit '@me/draft-kit' is listed, but ${fs.realpathSync(dir)} contains '@me/other-kit'.`,
    );
  });
});

describe("the local warning", () => {
  it("names one kit, or several", () => {
    const kit = (name: string) =>
      ({ name, install: { origin: "x", source: "npm", hasCode: false } }) as never;
    expect(localKitWarning([])).toBeUndefined();
    expect(localKitWarning([kit("@a/x-kit")])).toBe(
      "The kit '@a/x-kit' is installed from outside druckform. Its LaTeX is not contained when rendering locally; render with --engine docker to contain it.",
    );
    expect(localKitWarning([kit("@a/x-kit"), kit("@b/y-kit")])).toBe(
      "The kits '@a/x-kit', '@b/y-kit' are installed from outside druckform. Their LaTeX is not contained when rendering locally; render with --engine docker to contain it.",
    );
  });

  it("a render using an installed kit has exactly one", async () => {
    kp.installTgz(BOX, BOX_FILES, { alias: "brand" });
    const { out, code } = await render(writeDoc("use: [brand]", "::box"));
    expect(code).toBe(0);
    expect(out.warnings?.filter((w) => LOCAL.test(w.message))).toHaveLength(1);
  });

  it("is left out when LaTeX is contained", async () => {
    kp.installTgz(BOX, BOX_FILES, { alias: "brand" });
    process.env.DRUCKFORM_LATEX_CONTAINMENT = "landlock";
    const { out, code } = await render(writeDoc("use: [brand]", "::box"));
    expect(code).toBe(0);
    expect((out.warnings ?? []).filter((w) => LOCAL.test(w.message))).toHaveLength(0);
  });

  it("is left out for a document that uses only bundled kits", async () => {
    kp.installTgz(BOX, BOX_FILES);
    const { out, code } = await render(writeDoc("use: [consulting]", "Text"));
    expect(code).toBe(0);
    expect((out.warnings ?? []).filter((w) => LOCAL.test(w.message))).toHaveLength(0);
  });

  it("comes with the kit's own warnings when it replaces a bundled kit", async () => {
    kp.installTgz("@druckform/consulting-kit", BOX_FILES);
    const { out, code } = await render(writeDoc("use: [consulting]", "::box"));
    expect(code).toBe(0);
    const messages = (out.warnings ?? []).map((w) => w.message);
    expect(messages).toContain(
      "The installed kit '@druckform/consulting-kit' replaces the kit bundled with druckform.",
    );
    expect(messages.filter((m) => LOCAL.test(m))).toHaveLength(1);
  });
});

describe("kits a project takes from the user-wide list", () => {
  const NOT_A_TERMINAL: Asker = {
    interactive: false,
    ask: () => Promise.reject(new Error("must not ask")),
  };
  const missing = (source: string) =>
    `The project uses '${BOX}' from your own kits, but it is not installed. Install it with druck kit add -g ${source}, or through the skill that provides it.`;

  /** Packs the box kit outside the project and adds it to the user-wide list. */
  async function addUserWide(): Promise<string> {
    const stage = path.join(root, "stage-user");
    writeFiles(path.join(stage, "package"), {
      "package.json": kitPackageJson(BOX),
      ...BOX_FILES,
    });
    const tgz = path.join(root, "skill", "box.tgz");
    fs.mkdirSync(path.dirname(tgz), { recursive: true });
    createTar({ gzip: true, file: tgz, cwd: stage, sync: true, portable: true }, ["package"]);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await kitAdd(tgz, { global: true, cwd: proj, asker: NOT_A_TERMINAL })).toBe(0);
    vi.restoreAllMocks();
    return tgz;
  }

  function referenceInProject(value: string): void {
    fs.writeFileSync(
      path.join(proj, "druckform.yaml"),
      `template: base\nkits:\n  "${BOX}": ${value}\n`,
    );
    fs.writeFileSync(
      path.join(proj, "druckform.lock"),
      `lockfileVersion: 1\nkits:\n  "${BOX}":\n    resolved: user\n`,
    );
  }

  const project = () => loadProject(path.join(proj, "druckform.yaml"));

  it("loads the user-wide kit with the project's alias", async () => {
    const tgz = await addUserWide();
    referenceInProject("{ source: user, alias: brand }");
    const userWide = installedKits(undefined).kits.find((k) => k.name === BOX);
    const kit = installedKits(project()).kits.find((k) => k.name === BOX);
    expect(kit?.install?.source).toBe("user");
    expect(kit?.install?.origin).toBe(`file:${fs.realpathSync(tgz)}`);
    expect(kit?.install?.alias).toBe("brand");
    expect(kit?.dir).toBe(userWide?.dir);
    expect(kit?.dir.startsWith(path.join(root, "home", "kits"))).toBe(true);
    const { out, code } = await components("brand");
    expect(code).toBe(0);
    expect(out.components.find((c) => c.name === "box")?.kit).toBe(BOX);
  });

  it("is not installed when the user-wide list does not have it", () => {
    referenceInProject("user");
    expect(() => installedKits(project())).toThrow(missing(BOX));
  });

  it("is not installed when the user-wide lockfile is gone, naming the user-wide source", async () => {
    const tgz = await addUserWide();
    referenceInProject("user");
    fs.rmSync(path.join(root, "home", "kits.lock"));
    expect(() => installedKits(project())).toThrow(missing(`file:${tgz}`));
  });
});
