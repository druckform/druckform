import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The tests read the composed LaTeX instead of compiling it.
const composed = vi.hoisted(() => ({ tex: "" }));
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn((texPath: string) => {
    composed.tex = fs.readFileSync(texPath, "utf8");
    return { ok: true, log: "" };
  }),
}));
vi.mock("../../src/diagram/mermaid.js", () => ({ renderMermaid: vi.fn(() => "/tmp/m.pdf") }));
vi.mock("../../src/diagram/plantuml.js", () => ({ renderPlantUML: vi.fn(() => "/tmp/p.pdf") }));

import { componentsCommand } from "../../src/commands/components.js";
import { doctorCommand } from "../../src/commands/doctor.js";
import { loadExternalStyle } from "../../src/commands/external-style.js";
import { kitListCommand } from "../../src/commands/kit-list.js";
import { lintCommand } from "../../src/commands/lint.js";
import { previewComponentCommand, watchDirs } from "../../src/commands/preview-component.js";
import { renderCommand } from "../../src/commands/render.js";
import { resolveForDocument } from "../../src/commands/resolve-document.js";
import { templatesCommand } from "../../src/commands/templates.js";
import { renderMermaid } from "../../src/diagram/mermaid.js";
import { renderPlantUML } from "../../src/diagram/plantuml.js";
import { parseDocument } from "../../src/parse/parser.js";
import type { Project } from "../../src/project/project.js";
import { Sandbox } from "../../src/sandbox/sandbox.js";
import type {
  ComponentsContract,
  Finding,
  KitsContract,
  LintContract,
  RenderContract,
  TemplatesContract,
} from "../../src/sdk/types.js";
import { BUNDLED_TEMPLATES_DIR, loadCatalog } from "../../src/template/catalog.js";
import { run } from "../helpers/run-command.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

let root: string;
let kits: string;
beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-project-")));
  kits = path.join(root, "kits");
  fs.mkdirSync(kits);
  composed.tex = "";
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

interface DocOpts {
  style?: string;
  template?: string;
}

const at = (rel: string) => path.join(root, rel);
const projectFile = () => at("p/druckform.yaml");

const lintText = (file: string, o: DocOpts, json: boolean) =>
  lintCommand(o.template, file, o.style, json, false, { kitDirs: [kits] });
const renderText = (file: string, o: DocOpts, json: boolean) =>
  renderCommand(o.template, o.style, file, at("assets"), at("out.pdf"), json, { kitDirs: [kits] });

const lint = (file: string, o: DocOpts = {}) => run<LintContract>(() => lintText(file, o, true));
const render = (file: string, o: DocOpts = {}) =>
  run<RenderContract>(() => renderText(file, o, true));

const commands = [
  ["render", renderText],
  ["lint", lintText],
] as const;

/** Writes a document one folder below the project's and returns its path. */
function writeDoc(frontmatter = "", body = "Text", name = "p/2026/doc.md"): string {
  writeFiles(root, { [name]: `---\n${frontmatter}\n---\n\n${body}\n` });
  return at(name);
}

/** A project template whose `document` component writes `MARK-<name>`. */
const markedTemplate = (name: string) => ({
  [`p/templates/${name}/template.yaml`]: `name: ${name}\nextends: base\n`,
  [`p/templates/${name}/components/document.component.yaml`]:
    "name: document\ndescription: Shell\nparams: {}\nslots: { children: true }\n" +
    `emits: |\n  %MARK-${name}\n  \\begin{document}\n  {{body}}\n  \\end{document}\n`,
});

/** The one error both lint and render report for `file`. */
async function onlyError(file: string, o: DocOpts = {}): Promise<Finding> {
  const linted = await lint(file, o);
  const rendered = await render(file, o);
  expect(linted).toMatchObject({ code: 1, out: { ok: false } });
  expect(linted.out.findings).toHaveLength(1);
  expect(rendered).toMatchObject({ code: 1, out: { status: "error", pdf: null } });
  expect(rendered.out.error?.findings).toEqual(linted.out.findings);
  expect(rendered.out.error?.summary).toBe(linted.out.findings[0]?.message);
  return linted.out.findings[0] as Finding;
}

/** Runs a command in text mode and returns its exit code and the lines of stderr. */
async function textMode(command: () => Promise<void>): Promise<{ code: number; err: string[] }> {
  const err: string[] = [];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation((s) => void err.push(String(s)));
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {
    throw new Error("exit");
  });
  let code = 0;
  await command().catch((e: Error) => {
    if (e.message !== "exit") throw e;
    code = Number(exit.mock.calls[0]?.[0]);
  });
  vi.restoreAllMocks();
  return { code, err };
}

describe("the template of a document", () => {
  beforeEach(() => {
    writeFiles(root, {
      ...markedTemplate("project"),
      ...markedTemplate("document"),
      ...markedTemplate("option"),
    });
  });
  const marks = () => composed.tex.match(/MARK-\w+/g);

  it.each([
    ["base when nothing is set", "", "", undefined, null],
    ["the project's", "template: project", "", undefined, ["MARK-project"]],
    [
      "the document's over the project's",
      "template: project",
      "template: document",
      undefined,
      ["MARK-document"],
    ],
    ["that of -t over both", "template: project", "template: document", "option", ["MARK-option"]],
    [
      "the project's when the document's is empty",
      "template: project",
      'template: ""',
      undefined,
      ["MARK-project"],
    ],
    ["base when the project's is empty", 'template: ""', "", undefined, null],
  ])("is %s", async (_, project, frontmatter, template, expected) => {
    writeFiles(root, { "p/druckform.yaml": project });
    const { out } = await render(writeDoc(frontmatter), template ? { template } : {});
    expect(out.status).toBe("ok");
    expect(composed.tex).toContain("\\begin{document}");
    expect(marks()).toEqual(expected);
  });

  it("is base outside a project", async () => {
    const file = writeDoc("", "Text", "outside/doc.md");
    expect((await lint(file)).out).toMatchObject({ ok: true, findings: [] });
    expect((await render(file)).out.status).toBe("ok");
    expect(marks()).toBeNull();
  });

  it.each(["{ name: document }", "[{ name: document }]", "[]"])("cannot be %s", async (value) => {
    writeFiles(root, { "p/druckform.yaml": "template: project" });
    const expected = {
      severity: "error",
      component: "template",
      message: "'template' in the document's frontmatter must be the name of a template.",
    };
    const file = writeDoc(`template: ${value}`);
    expect(await onlyError(file)).toEqual(expected);
    expect(await onlyError(writeDoc(`template: ${value}`, "Text", "outside/doc.md"))).toEqual(
      expected,
    );
    // -t replaces the document's value, so it is not looked at.
    expect((await render(file, { template: "option" })).out.status).toBe("ok");
  });

  it("can be a list with one name", async () => {
    const file = writeDoc("template: [report]", "Text", "outside/doc.md");
    const catalog = loadCatalog();
    const sandbox = Sandbox.fromCatalog(catalog, "none");
    const result = await resolveForDocument(parseDocument(file), undefined, catalog, sandbox);
    sandbox.close();
    expect(result).toMatchObject({ resolved: { name: "report" } });
    expect((await lint(file)).out).toMatchObject({ ok: true, findings: [] });
    expect((await render(file)).out.status).toBe("ok");
  });

  it("names druckform.yaml when the project's template does not exist", async () => {
    writeFiles(root, { "p/druckform.yaml": "template: gone" });
    expect(await onlyError(writeDoc())).toEqual({
      severity: "error",
      component: "template",
      message: `Template not found: 'gone' (named in ${projectFile()})`,
    });
    const own = await onlyError(writeDoc("template: gone"));
    expect(own.message).toBe("Template not found: 'gone'");
  });
});

describe("the style of a document", () => {
  const accent = (hex: string) => `tokens: { colors: { accent: "#${hex}" } }\n`;
  const used = () => /\\definecolor\{druckAccent\}\{HTML\}\{(\w+)\}/.exec(composed.tex)?.[1];
  beforeEach(() => {
    writeFiles(root, {
      "p/templates/acme/template.yaml": `name: acme\nextends: base\nstyle:\n  ${accent("111111")}`,
      "p/brand.yaml": accent("222222"),
      "option.yaml": accent("333333"),
    });
  });

  it.each([
    ["the template's", "", undefined, "111111"],
    ["the project's over the template's", "style: brand.yaml", undefined, "222222"],
    ["that of --style over both", "style: brand.yaml", "option.yaml", "333333"],
  ])("is %s", async (_, project, style, expected) => {
    writeFiles(root, { "p/druckform.yaml": `template: acme\n${project}\n` });
    const { out } = await render(writeDoc(), style ? { style: at(style) } : {});
    expect(out.status).toBe("ok");
    expect(used()).toBe(expected);
  });

  it("keeps the project's tokens that --style does not set", async () => {
    writeFiles(root, {
      "p/druckform.yaml": "style: brand.yaml",
      "other.yaml": 'tokens: { colors: { extra: "#444444" } }\n',
    });
    await render(writeDoc(), { style: at("other.yaml") });
    expect(used()).toBe("222222");
    expect(composed.tex).toContain("444444");
  });

  it("settles a clash of two kits over a token", async () => {
    writeKit(kits, "one", "@acme/one-kit", {
      "kit.yaml": 'tokens: { colors: { mark: "#111111" } }\n',
    });
    writeKit(kits, "two", "@acme/two-kit", {
      "kit.yaml": 'tokens: { colors: { mark: "#222222" } }\n',
    });
    const file = writeDoc('use: ["@acme/one-kit", "@acme/two-kit"]');
    writeFiles(root, { "p/druckform.yaml": "" });
    expect((await lint(file)).out.findings).toHaveLength(1);
    expect((await render(file)).out.warnings).toHaveLength(1);

    writeFiles(root, {
      "p/druckform.yaml": "style: brand.yaml",
      "p/brand.yaml": 'tokens: { colors: { mark: "#333333" } }\n',
    });
    expect((await lint(file)).out.findings).toEqual([]);
    expect((await render(file)).out.warnings).toBeUndefined();
    expect(composed.tex).toContain("333333");
  });

  it("that does not exist is one finding", async () => {
    writeFiles(root, { "p/druckform.yaml": "style: missing.yaml" });
    expect(await onlyError(writeDoc())).toEqual({
      severity: "error",
      component: "style",
      message: `${projectFile()}: the style file '${at("p/missing.yaml")}' does not exist.`,
    });
  });

  it.each([
    ["has the wrong shape", "tokens: 3\n"],
    ["is not valid YAML", 'tokens: "a\n'],
  ])("that %s is one finding with its path", async (_, text) => {
    writeFiles(root, { "p/druckform.yaml": "style: brand.yaml", "p/brand.yaml": text });
    const error = await onlyError(writeDoc());
    expect(error.component).toBe("style");
    expect(error.message.startsWith(`${at("p/brand.yaml")}: `)).toBe(true);
  });
});

describe("the components of a project", () => {
  const signature = (extra = "") =>
    "name: signature\ndescription: S\nparams: { name: { type: string, required: true } }\n" +
    `${extra}emits: "SIGNED-{{name}}"\n`;
  const body = ':::signature{name="Ada"}\n:::';

  it("can be used in a document", async () => {
    writeFiles(root, {
      "p/druckform.yaml": "",
      "p/components/signature.component.yaml": signature(),
    });
    const file = writeDoc("", body);
    expect((await lint(file)).out).toMatchObject({ ok: true, findings: [] });
    expect((await render(file)).out.status).toBe("ok");
    expect(composed.tex).toContain("SIGNED-Ada");
    // Another project does not see it.
    expect((await lint(writeDoc("", body, "outside/doc.md"))).out.ok).toBe(false);
  });

  it("have their params checked", async () => {
    writeFiles(root, {
      "p/druckform.yaml": "",
      "p/components/signature.component.yaml": signature(),
    });
    const { out } = await lint(writeDoc("", ":::signature\n:::"));
    expect(out.findings).toHaveLength(1);
    expect(out.findings[0]).toMatchObject({ severity: "error", component: "signature" });
    expect(out.findings[0]?.message).toContain("name");
  });

  it("can get their colours from the project's style", async () => {
    writeFiles(root, {
      "p/druckform.yaml": "",
      "p/components/signature.component.yaml": signature("requiredTokens: [ink]\n"),
      "p/brand.yaml": 'tokens: { colors: { ink: "#123456" } }\n',
    });
    const file = writeDoc("", body);
    const { out } = await lint(file);
    expect(out.findings).toHaveLength(1);
    expect(out.findings[0]?.message).toContain("ink");
    expect((await render(file)).out.status).toBe("error");

    writeFiles(root, { "p/druckform.yaml": "style: brand.yaml" });
    expect((await lint(file)).out).toMatchObject({ ok: true, findings: [] });
    expect((await render(file)).out.status).toBe("ok");
  });

  it("that clash with a kit are one finding", async () => {
    writeKit(kits, "x", "@x/kit", { "components/signature.component.yaml": signature() });
    writeFiles(root, {
      "p/druckform.yaml": "",
      "p/components/signature.component.yaml": signature(),
    });
    const error = await onlyError(writeDoc('use: ["@x/kit"]', body));
    expect(error.component).toBe("project");
    expect(error.message).toContain("the active kit '@x/kit'");
  });
});

describe("the project in the output", () => {
  it("is in the contracts, also with lint errors", async () => {
    writeFiles(root, { "p/druckform.yaml": "" });
    const good = writeDoc();
    expect((await lint(good)).out).toMatchObject({ ok: true, project: projectFile() });
    expect((await render(good)).out).toMatchObject({ status: "ok", project: projectFile() });
    const bad = writeDoc("", ":::nope\nx\n:::", "p/bad.md");
    expect((await lint(bad)).out).toMatchObject({ ok: false, project: projectFile() });
    expect((await render(bad)).out).toMatchObject({ status: "error", project: projectFile() });
  });

  it("is absent outside a project", async () => {
    const file = writeDoc("", "Text", "outside/doc.md");
    expect((await lint(file)).out).not.toHaveProperty("project");
    expect((await render(file)).out).not.toHaveProperty("project");
  });

  it.each(commands)("%s prints it before the profile", async (_, command) => {
    writeFiles(root, { "p/druckform.yaml": "" });
    const inside = await textMode(() => command(writeDoc(), {}, false));
    expect(inside.err.slice(0, 2)).toEqual([
      `project: ${projectFile()}`,
      expect.stringMatching(/^Profile: /),
    ]);
    const file = writeDoc("", "Text", "outside/doc.md");
    const outside = await textMode(() => command(file, {}, false));
    expect(outside.err[0]).toMatch(/^Profile: /);
  });

  it("finds the project of a document given by a relative path", async () => {
    writeFiles(root, { "p/druckform.yaml": "" });
    const file = path.relative(process.cwd(), writeDoc());
    expect((await lint(file)).out.project).toBe(projectFile());
  });
});

describe("errors", () => {
  it("an unknown key in druckform.yaml is one finding", async () => {
    writeFiles(root, { "p/druckform.yaml": "mounts: {}" });
    expect(await onlyError(writeDoc())).toEqual({
      severity: "error",
      component: "project",
      message: `${projectFile()}: unknown key 'mounts'. Allowed: 'template', 'style', 'permissions', 'kits'.`,
    });
  });

  it.skipIf(process.getuid?.() === 0)("an unreadable druckform.yaml is one finding", async () => {
    writeFiles(root, { "p/druckform.yaml": "" });
    fs.chmodSync(projectFile(), 0o000);
    expect(await onlyError(writeDoc())).toEqual({
      severity: "error",
      component: "project",
      message: expect.stringContaining(`${projectFile()} cannot be read: `),
    });
  });

  it("a file in place of the templates folder is one finding", async () => {
    writeFiles(root, { "p/druckform.yaml": "", "p/templates": "" });
    expect(await onlyError(writeDoc())).toEqual({
      severity: "error",
      component: "project",
      message: `${at("p/templates")} is a file, but must be a folder.`,
    });
  });

  describe.each([
    ["a missing document", "missing.md", (file: string) => `Document not found: ${file}`],
    ["a folder", "folder", (file: string) => `${file} is a folder, not a document.`],
    // The system's own wording follows the path.
    ["a path below a file", "file.md/x.md", (file: string) => `${file} cannot be read: `],
  ])("%s", (_, name, message) => {
    let file: string;
    beforeEach(() => {
      writeFiles(root, { "folder/x.txt": "", "file.md": "" });
      file = path.relative(process.cwd(), at(name));
    });

    it("is one finding", async () => {
      const error = await onlyError(file);
      expect(error).toEqual({
        severity: "error",
        component: "document",
        message: expect.stringContaining(message(file)),
      });
    });

    it.each(commands)("%s prints it as text", async (_command, command) => {
      const { code, err } = await textMode(() => command(file, {}, false));
      expect(code).toBe(1);
      expect(err.join("\n")).toContain(message(file));
      expect(err.join("\n")).not.toMatch(/\n\s+at /);
    });
  });
});

describe("the folders of diagram themes", () => {
  const PLAIN = "tokens: {}\n";
  const MERMAID = "tokens: {}\ndiagrams: { mermaid: { themeVariablesRef: m.json } }\n";
  const PLANTUML = "tokens: {}\ndiagrams: { plantuml: { skinRef: p.puml } }\n";
  const FALLBACK = "/fallback";

  it.each([
    ["no style", undefined, undefined, FALLBACK, FALLBACK],
    ["--style without diagrams", undefined, PLAIN, "option", "option"],
    ["a project style without diagrams", PLAIN, undefined, FALLBACK, FALLBACK],
    ["a project style with mermaid", MERMAID, undefined, "p", FALLBACK],
    ["plantuml in the project's, mermaid in --style", PLANTUML, MERMAID, "option", "p"],
    ["mermaid in both", MERMAID, MERMAID, "option", "option"],
  ])("%s", (_, project, option, mermaid, plantuml) => {
    writeFiles(root, {
      ...(project ? { "p/brand.yaml": project } : {}),
      ...(option ? { "option/style.yaml": option } : {}),
    });
    const settings: Project = {
      dir: at("p"),
      file: projectFile(),
      ...(project ? { stylePath: at("p/brand.yaml") } : {}),
    };
    const { themeDirs } = loadExternalStyle(option ? at("option/style.yaml") : undefined, settings);
    const abs = (dir: string) => (dir === FALLBACK ? dir : at(dir));
    expect(themeDirs(FALLBACK)).toEqual({ mermaid: abs(mermaid), plantuml: abs(plantuml) });
  });

  it("reach the diagram renderers", async () => {
    writeFiles(root, {
      "p/druckform.yaml": "style: brand.yaml",
      "p/brand.yaml": PLANTUML,
      "option/style.yaml": MERMAID,
    });
    const file = writeDoc("", "```mermaid\na\n```\n\n```plantuml\nb\n```");
    await render(file, { style: at("option/style.yaml") });
    expect(vi.mocked(renderMermaid).mock.lastCall?.[4]).toBe(at("option"));
    expect(vi.mocked(renderPlantUML).mock.lastCall?.[4]).toBe(at("p"));
  });
});

describe("commands without a document", () => {
  interface Opts {
    use?: string;
    style?: string;
    cwd?: string;
  }
  // Always a subfolder, so the project has to be searched for.
  const options = ({ use, cwd }: Opts) => ({
    kitDirs: [kits],
    cwd: cwd ?? at("p/2026"),
    ...(use !== undefined ? { use } : {}),
  });
  const templates = (o: Opts = {}) =>
    run<TemplatesContract>(() => templatesCommand(true, options(o)));
  const kitList = (o: Opts = {}) => run<KitsContract>(() => kitListCommand(true, options(o)));
  const components = (template: string, o: Opts = {}) =>
    run<ComponentsContract>(() => componentsCommand(template, true, options(o)));
  const doctor = (template: string, o: Opts = {}) =>
    run<LintContract>(() => doctorCommand(template, true, options(o)));
  const preview = (template: string, name: string, o: Opts = {}, children?: string) =>
    run<RenderContract>(() =>
      previewComponentCommand(
        template,
        name,
        undefined,
        children,
        o.style,
        at("out.pdf"),
        true,
        false,
        options(o),
      ),
    );

  const ink = (hex: string) => `tokens: { colors: { ink: "#${hex}" } }\n`;
  beforeEach(() => {
    writeFiles(root, {
      "p/druckform.yaml": "",
      "p/2026/x.txt": "",
      "outside/x.txt": "",
      "p/templates/acme/template.yaml": "name: acme\nextends: base\n",
      "p/components/signature.component.yaml": componentYaml("signature"),
    });
  });

  it("know the templates and components of the project", async () => {
    const acme = { name: "acme", extends: "base", origin: "user" };
    expect((await templates()).out.templates).toContainEqual(acme);
    const names = async (o?: Opts) =>
      (await components("base", o)).out.components.map(({ name }) => name);
    expect(await names()).toContain("signature");

    const outside = { cwd: at("outside") };
    expect((await templates(outside)).out.templates).not.toContainEqual(acme);
    expect(await names(outside)).not.toContain("signature");
  });

  it("start in the current folder", async () => {
    vi.spyOn(process, "cwd").mockReturnValue(at("p/2026"));
    const { out } = await run<TemplatesContract>(() => templatesCommand(true));
    expect(out.templates.map(({ name }) => name)).toContain("acme");
  });

  it("report an invalid druckform.yaml as one finding", async () => {
    writeFiles(root, { "p/druckform.yaml": "mounts: {}" });
    const expected = [
      {
        severity: "error",
        component: "project",
        message: `${projectFile()}: unknown key 'mounts'. Allowed: 'template', 'style', 'permissions', 'kits'.`,
      },
    ];
    for (const command of [
      templates,
      kitList,
      () => components("base"),
      () => preview("base", "infobox"),
    ]) {
      const { out, code } = await command();
      expect(code).toBe(1);
      expect(out.error?.findings).toEqual(expected);
    }
    for (const o of [{}, { use: "" }]) {
      expect(await doctor("base", o)).toMatchObject({ code: 1, out: { findings: expected } });
    }
  });

  it("report a missing project style as one finding when they use it", async () => {
    writeFiles(root, { "p/druckform.yaml": "style: missing.yaml" });
    const message = `${projectFile()}: the style file '${at("p/missing.yaml")}' does not exist.`;
    const expected = [{ severity: "error", component: "style", message }];
    const failed = { code: 1, out: { error: { summary: message, findings: expected } } };
    expect(await components("base")).toMatchObject(failed);
    expect(await preview("base", "infobox")).toMatchObject(failed);
    for (const o of [{}, { use: "" }]) {
      expect(await doctor("base", o)).toMatchObject({ code: 1, out: { findings: expected } });
    }
    expect((await templates()).code).toBe(0);
    expect((await kitList()).code).toBe(0);
  });

  it("give no warning for a token clash that the project's style settles", async () => {
    for (const [kit, hex] of [
      ["one", "111111"],
      ["two", "222222"],
    ] as const) {
      writeKit(kits, kit, `@acme/${kit}-kit`, { "kit.yaml": ink(hex) });
    }
    const use = { use: "@acme/one-kit,@acme/two-kit" };
    expect((await doctor("acme", use)).out.findings).toHaveLength(1);

    writeFiles(root, { "p/druckform.yaml": "style: brand.yaml", "p/brand.yaml": ink("333333") });
    expect(await doctor("acme", use)).toMatchObject({ code: 0, out: { findings: [] } });
    const listed = await components("acme", use);
    expect(listed.code).toBe(0);
    expect(listed.out).not.toHaveProperty("error");
  });

  describe("preview-component", () => {
    const used = () => /\\definecolor\{druckInk\}\{HTML\}\{(\w+)\}/.exec(composed.tex)?.[1];

    it("uses the project's style, with --style on top", async () => {
      writeFiles(root, {
        "p/druckform.yaml": "style: brand.yaml",
        "p/brand.yaml": ink("111111"),
        "option.yaml": ink("222222"),
      });
      expect((await preview("acme", "signature")).out.status).toBe("ok");
      expect(composed.tex).toContain("signature");
      expect(used()).toBe("111111");
      await preview("acme", "signature", { style: at("option.yaml") });
      expect(used()).toBe("222222");
    });

    it("finds a diagram theme next to the project's style", async () => {
      writeFiles(root, {
        "p/druckform.yaml": "style: design/brand.yaml",
        "p/design/brand.yaml": "tokens: {}\ndiagrams: { mermaid: { themeVariablesRef: m.json } }\n",
      });
      await preview("acme", "infobox", {}, "```mermaid\na\n```");
      expect(vi.mocked(renderMermaid).mock.lastCall?.[4]).toBe(at("p/design"));
    });

    it("watches the folders of the project that exist, but not the project itself", () => {
      const watched = () => watchDirs(loadCatalog({ kitDirs: [kits], projectFrom: at("p/2026") }));
      expect(watched()).toEqual([BUNDLED_TEMPLATES_DIR, at("p/templates"), at("p/components")]);
      fs.rmSync(at("p/components"), { recursive: true });
      process.env.DRUCKFORM_TEMPLATES_DIR = at("missing");
      expect(watched()).toEqual([at("p/templates")]);
      process.env.DRUCKFORM_TEMPLATES_DIR = at("p/templates");
      expect(watched()).toEqual([at("p/templates")]);
      Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
    });

    it("watches the same folders as before outside a project", () => {
      writeKit(kits, "one", "@acme/one-kit");
      expect(watchDirs(loadCatalog({ kitDirs: [kits], projectFrom: at("outside") }))).toEqual([
        BUNDLED_TEMPLATES_DIR,
        path.join(kits, "one"),
      ]);
    });
  });

  describe("doctor", () => {
    it("reports a template component that clashes with a project component", async () => {
      writeFiles(root, {
        "p/templates/acme/components/signature.component.yaml": componentYaml("signature"),
      });
      const { out, code } = await doctor("acme");
      expect(code).toBe(1);
      expect(out.findings).toEqual([
        {
          severity: "error",
          component: "project",
          message: expect.stringContaining("a component of the template 'acme'"),
        },
      ]);
    });

    it("knows the colours of the project's style in a document shell", async () => {
      writeFiles(root, {
        "p/druckform.yaml": "style: brand.yaml",
        "p/brand.yaml": ink("111111"),
        "p/templates/acme/components/document.ts": `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "document", description: "d", acceptsChildren: true, requiredTokens: ["ink"] };
export const render = (_p, _c, ctx) => ctx.color("ink") + "%%DRUCKFORM_BODY%%";
`,
      });
      expect((await doctor("acme")).out.findings).toEqual([]);
    });

    describe("with a project component named like one the template overrides", () => {
      const finding = (params: string, extra = "") =>
        `name: finding\ndescription: d\nparams: { ${params} }\n${extra}slots: { children: true }\nemits: "{{children}}"\n`;
      const ID = "id: { type: string, required: true }";
      const override = (params: string, ...names: string[]) =>
        writeFiles(root, {
          "p/templates/acme/template.yaml":
            "name: acme\nextends: base\noverrides:\n" +
            names.map((kit) => `  "${kit}": { finding: { source: f.yaml } }\n`).join(""),
          "p/templates/acme/f.yaml": finding(params),
        });
      beforeEach(() => {
        writeKit(kits, "consulting", "@druckform/consulting-kit", {
          "components/finding.component.yaml": finding(ID, "ref: finding\n"),
        });
        writeFiles(root, { "p/components/finding.component.yaml": finding("") });
      });

      it("checks the override without reporting the clash", async () => {
        override(ID, "consulting");
        expect((await doctor("acme")).out.findings).toEqual([]);
        override("", "consulting");
        expect((await doctor("acme")).out.findings).toEqual([
          {
            severity: "error",
            component: expect.stringMatching(/-finding$/),
            message: expect.stringContaining("missing param 'id'"),
          },
        ]);
      });

      it("does the same when two overridden kits clash as well", async () => {
        writeKit(kits, "x", "@x/kit", { "components/finding.component.yaml": finding(ID) });
        override(ID, "consulting", "@x/kit");
        expect((await doctor("acme")).out.findings).toEqual([]);
        override("", "consulting", "@x/kit");
        expect((await doctor("acme")).out.findings).toHaveLength(2);
      });

      it("does the same for a clash over a reference type", async () => {
        fs.rmSync(at("p/components/finding.component.yaml"));
        writeFiles(root, {
          "p/components/result.component.yaml": componentYaml("result", "ref: finding\n"),
        });
        override(ID, "consulting");
        expect((await doctor("acme")).out.findings).toEqual([]);
      });

      it("reports another error instead of the clash", async () => {
        writeFiles(root, {
          "p/templates/acme/template.yaml":
            "name: acme\nextends: base\noverrides: { consulting: { nope: { source: f.yaml } } }\n",
        });
        const { findings } = (await doctor("acme")).out;
        expect(findings).toHaveLength(1);
        expect(findings[0]?.message).toContain("has no component 'nope'");
      });

      it("reports the clash for the kits of --use", async () => {
        override(ID, "consulting");
        expect((await doctor("acme", { use: "consulting" })).out.findings).toEqual([
          {
            severity: "error",
            component: "project",
            message: expect.stringContaining("the active kit '@druckform/consulting-kit'"),
          },
        ]);
      });
    });
  });
});
