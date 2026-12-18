import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { c as createTar } from "tar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Renders read the composed LaTeX instead of compiling it.
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn(() => ({ ok: true, log: "" })),
}));

import { componentsCommand } from "../../src/commands/components.js";
import { renderCommand } from "../../src/commands/render.js";
import { integrityOf, storeInCache } from "../../src/kit/install/cache.js";
import { DRUCKFORM_VERSION } from "../../src/kit/install/check.js";
import { localKitWarning } from "../../src/kit/install/installed.js";
import {
  type LockedKit,
  resolvedFileSource,
  writeLockfile,
} from "../../src/kit/install/lockfile.js";
import { findKit } from "../../src/kit/loader.js";
import { ownerOf } from "../../src/sandbox/owners.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import type { ComponentsContract, RenderContract } from "../../src/sdk/types.js";
import {
  BUNDLED_KITS_DIR,
  BUNDLED_TEMPLATES_DIR,
  loadCatalog,
} from "../../src/template/catalog.js";
import { run } from "../helpers/run-command.js";
import { componentYaml, writeFiles } from "../helpers/temp-kit.js";

const [MAJOR, MINOR] = DRUCKFORM_VERSION.split(".");
const SUPPORTED = `${MAJOR}.${MINOR}`;
const BOX = "@acme/box-kit";
const LOCAL = /installed from outside druckform/;

let root: string;
let proj: string;
const locked = new Map<string, LockedKit>();
const declared: string[] = [];

function makeWritable(p: string): void {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) return;
  fs.chmodSync(p, st.isDirectory() ? 0o755 : 0o644);
  if (st.isDirectory()) for (const name of fs.readdirSync(p)) makeWritable(path.join(p, name));
}

beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  Reflect.deleteProperty(process.env, "DRUCKFORM_LATEX_CONTAINMENT");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-installed-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
  proj = path.join(root, "proj");
  fs.mkdirSync(proj, { recursive: true });
  locked.clear();
  declared.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  Reflect.deleteProperty(process.env, "DRUCKFORM_LATEX_CONTAINMENT");
  makeWritable(root);
  fs.rmSync(root, { recursive: true, force: true });
});

function packageJson(name: string, versions = [SUPPORTED], version = "1.0.0"): string {
  return JSON.stringify({ name, version, druckform: { versions } });
}

function writeProject(): void {
  fs.writeFileSync(
    path.join(proj, "druckform.yaml"),
    `# my project\ntemplate: base\nkits:\n${declared.join("\n")}\n`,
  );
  writeLockfile(path.join(proj, "druckform.lock"), locked);
}

/** Packs a kit into `<proj>/vendor`, stores it in the cache and lists it in the project. */
function installTgz(
  name: string,
  files: Record<string, string>,
  opts: { alias?: string; versions?: string[]; version?: string } = {},
): { tgz: string; dir: string } {
  const version = opts.version ?? "1.0.0";
  const stage = path.join(root, "stage", name.replace("/", "_"));
  writeFiles(path.join(stage, "package"), {
    "package.json": packageJson(name, opts.versions, version),
    ...files,
  });
  const tgz = path.join(proj, "vendor", `${name.replace(/[@/]/g, "_")}-${version}.tgz`);
  fs.mkdirSync(path.dirname(tgz), { recursive: true });
  createTar({ gzip: true, file: tgz, cwd: stage, sync: true, portable: true }, ["package"]);
  const integrity = integrityOf(tgz);
  const dir = storeInCache(tgz, name, version, integrity, true, `file:${fs.realpathSync(tgz)}`);
  const spec = `file:./vendor/${path.basename(tgz)}`;
  declared.push(
    opts.alias === undefined
      ? `  "${name}": "${spec}"`
      : `  "${name}": { source: "${spec}", alias: ${opts.alias} }`,
  );
  locked.set(name, {
    name,
    version,
    resolved: resolvedFileSource("tgz", tgz, proj),
    integrity,
    permissions: NO_PERMISSIONS,
  });
  writeProject();
  return { tgz, dir };
}

/** Lists a folder kit (used in place) in the project. */
function installFolder(name: string, files: Record<string, string>): string {
  const dir = path.join(root, "draft-kit");
  writeFiles(dir, { "package.json": packageJson(name), ...files });
  declared.push(`  "${name}": "file:../draft-kit"`);
  locked.set(name, {
    name,
    resolved: resolvedFileSource("folder", dir, proj),
    permissions: NO_PERMISSIONS,
  });
  writeProject();
  return dir;
}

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
    installTgz(BOX, BOX_FILES);
    const { out, code } = await components(BOX);
    expect(code).toBe(0);
    expect(out.components.find((c) => c.name === "box")?.kit).toBe(BOX);
  });

  it("a deleted cache folder is not installed", async () => {
    const { dir } = installTgz(BOX, BOX_FILES);
    makeWritable(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    const { out, code } = await components(BOX);
    expect(code).toBe(1);
    expect(out.error?.summary).toBe(notInstalled(BOX));
  });

  it("a cached file changed after install is not used (Review Focus 4)", async () => {
    const { dir } = installTgz(BOX, BOX_FILES);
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
    const { tgz } = installTgz(BOX, BOX_FILES);
    declared.length = 0;
    declared.push(`  "${BOX}": "^1.0.0"`);
    locked.set(BOX, {
      name: BOX,
      version: "1.0.0",
      resolved: `npm:${BOX}@1.0.0`,
      registry: "https://registry.npmjs.org/",
      integrity: integrityOf(tgz),
      permissions: NO_PERMISSIONS,
    });
    writeProject();
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(notInstalled(BOX));
  });

  it("a cached kit whose origin file names another origin is not installed", () => {
    const { dir } = installTgz(BOX, BOX_FILES);
    const file = path.join(dir, ".druckform-origin");
    fs.chmodSync(file, 0o644);
    const origin = fs.readFileSync(file, "utf8");
    // Same length, so only the origin check (not the size check) can notice.
    fs.writeFileSync(file, `${origin.slice(0, -1)}x`);
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(notInstalled(BOX));
  });

  it("a kit missing from the lockfile is not installed", () => {
    installTgz(BOX, BOX_FILES);
    locked.clear();
    writeProject();
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(notInstalled(BOX));
  });

  it("an installed kit is not visible when the project does not list it", () => {
    installTgz(BOX, BOX_FILES);
    declared.length = 0;
    locked.clear();
    writeProject();
    expect(loadCatalog({ projectFrom: proj }).kits.has(BOX)).toBe(false);
  });

  it("records where the kit came from", () => {
    const { tgz } = installTgz(BOX, BOX_FILES, { alias: "brand" });
    const kit = loadCatalog({ projectFrom: proj }).kits.get(BOX);
    expect(kit?.install).toEqual({
      origin: `file:${fs.realpathSync(tgz)}`,
      source: "tgz",
      alias: "brand",
      hasCode: false,
    });
  });

  it("a code component named by kit.yaml outside components/ counts as code", () => {
    installTgz(BOX, {
      "kit.yaml": "components:\n  pad: { source: lib/pad.ts }\n",
      "lib/pad.ts": 'export default { meta: { name: "pad" } };\n',
    });
    expect(loadCatalog({ projectFrom: proj }).kits.get(BOX)?.install?.hasCode).toBe(true);
  });

  it("the alias names the kit's templates", () => {
    installTgz(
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
    installTgz(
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
    installTgz(BOX, BOX_FILES, { alias: "brand" });
    expect(findKit("brand", loadCatalog({ projectFrom: proj }).kits)?.name).toBe(BOX);
  });

  it("an installed kit is a kit owner, never trusted", () => {
    const { dir } = installTgz(BOX, BOX_FILES);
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
    const { dir } = installTgz("@druckform/consulting-kit", BOX_FILES);
    const kit = loadCatalog({ projectFrom: proj }).kits.get("@druckform/consulting-kit");
    expect(kit?.dir).toBe(dir);
    expect(kit?.warnings).toContain(
      "The installed kit '@druckform/consulting-kit' replaces the kit bundled with druckform.",
    );
  });

  it("a kit made for another druckform is an error", () => {
    installTgz(BOX, BOX_FILES, { versions: ["99.0"] });
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(/supports druckform 99\.0/);
  });

  it("installed kits' templates join the catalog", () => {
    installTgz(BOX, {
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
    const dir = installFolder("@me/draft-kit", {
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
    const dir = installFolder("@me/draft-kit", BOX_FILES);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(() => loadCatalog({ projectFrom: proj })).toThrow(notInstalled("@me/draft-kit"));
  });

  it("a folder holding another kit is an error naming both", () => {
    const dir = installFolder("@me/draft-kit", BOX_FILES);
    fs.writeFileSync(path.join(dir, "package.json"), packageJson("@me/other-kit"));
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
    installTgz(BOX, BOX_FILES, { alias: "brand" });
    const { out, code } = await render(writeDoc("use: [brand]", "::box"));
    expect(code).toBe(0);
    expect(out.warnings?.filter((w) => LOCAL.test(w.message))).toHaveLength(1);
  });

  it("is left out when LaTeX is contained", async () => {
    installTgz(BOX, BOX_FILES, { alias: "brand" });
    process.env.DRUCKFORM_LATEX_CONTAINMENT = "landlock";
    const { out, code } = await render(writeDoc("use: [brand]", "::box"));
    expect(code).toBe(0);
    expect((out.warnings ?? []).filter((w) => LOCAL.test(w.message))).toHaveLength(0);
  });

  it("is left out for a document that uses only bundled kits", async () => {
    installTgz(BOX, BOX_FILES);
    const { out, code } = await render(writeDoc("use: [consulting]", "Text"));
    expect(code).toBe(0);
    expect((out.warnings ?? []).filter((w) => LOCAL.test(w.message))).toHaveLength(0);
  });

  it("comes with the kit's own warnings when it replaces a bundled kit", async () => {
    installTgz("@druckform/consulting-kit", BOX_FILES);
    const { out, code } = await render(writeDoc("use: [consulting]", "::box"));
    expect(code).toBe(0);
    const messages = (out.warnings ?? []).map((w) => w.message);
    expect(messages).toContain(
      "The installed kit '@druckform/consulting-kit' replaces the kit bundled with druckform.",
    );
    expect(messages.filter((m) => LOCAL.test(m))).toHaveLength(1);
  });
});
