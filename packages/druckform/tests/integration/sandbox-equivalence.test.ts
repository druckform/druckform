/**
 * The spec's anti-goal: running code components in a restricted process changes no output.
 * The bundled `base`, `examples` and `report` are copied to a temp folder, where they count as
 * a user's templates, so every code component runs restricted. The consulting kit is added
 * for this user, so its code runs restricted in both setups. `base` itself cannot be replaced by a user's template, so its copy is the template
 * `basecopy`, which extends `base` and redraws every component of it with the copied files;
 * the copied templates extend `basecopy`.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseUse } from "../../src/kit/use.js";
import { composeDocument } from "../../src/latex/composer.js";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import { Sandbox } from "../../src/sandbox/sandbox.js";
import { mergeStyle } from "../../src/style/merge.js";
import { BUNDLED_TEMPLATES_DIR, loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import {
  addConsultingKit,
  CONSULTING_NEEDS_NODE_26,
  RUNS_KIT_CODE,
} from "../helpers/consulting-kit.js";
import { writeFiles, writeKit } from "../helpers/temp-kit.js";

const PACKAGE = path.resolve(import.meta.dirname, "../..");
const E2E = path.resolve(PACKAGE, "../../tests/e2e/fixtures");
const E2E_TEMPLATES = path.join(E2E, "templates");

let root: string;
let userDir: string;
let workDir: string;
const sandboxes: Sandbox[] = [];

const copy = (from: string, to: string, edit?: (yaml: string) => string) => {
  // Other tests load the bundled components meanwhile, which writes temp files next to them.
  fs.cpSync(from, to, {
    recursive: true,
    filter: (src) => !path.basename(src).startsWith(".druckform-tmp-"),
  });
  if (!edit) return;
  const file = path.join(to, "template.yaml");
  fs.writeFileSync(file, edit(fs.readFileSync(file, "utf8")));
};
const toBaseCopy = (yaml: string) => yaml.replace(/^extends: base$/m, "extends: basecopy");

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sandbox-equiv-")));
  userDir = path.join(root, "templates");
  workDir = path.join(root, "work");
  fs.mkdirSync(workDir);
  copy(path.join(BUNDLED_TEMPLATES_DIR, "base"), path.join(userDir, "basecopy"), (yaml) =>
    yaml.replace(/^name: base$/m, "name: basecopy\nextends: base"),
  );
  for (const name of ["examples", "report"]) {
    copy(path.join(BUNDLED_TEMPLATES_DIR, name), path.join(userDir, name), toBaseCopy);
  }
  // acme extends report, so it stays as it is.
  copy(path.join(E2E_TEMPLATES, "acme"), path.join(userDir, "acme"));
  await addConsultingKit({ global: true, cwd: root });
});
afterAll(() => {
  for (const s of sandboxes.splice(0)) s.close();
  fs.rmSync(root, { recursive: true, force: true });
});

type Setup = "bundled" | "copies";

/** The LaTeX of `file` as `druck render` composes it, or the error it ends in. */
async function latex(file: string, setup: Setup): Promise<string> {
  const catalog =
    setup === "bundled"
      ? loadCatalog({ userTemplatesDir: E2E_TEMPLATES })
      : loadCatalog({ userTemplatesDir: userDir });
  const sandbox = Sandbox.fromCatalog(catalog, "granted");
  sandboxes.push(sandbox);
  const doc = parseDocument(file);
  let name = doc.frontmatter.template || "base";
  if (setup === "copies" && name === "base") name = "basecopy";
  try {
    const resolved = await resolveTemplate(name, catalog.templates, {
      kits: catalog.kits,
      use: parseUse(doc.frontmatterData?.use),
      sandbox,
    });
    if (setup === "copies") {
      // Every code component is a copy or the kit's, so none of them runs in this process.
      const code = Object.values(resolved.components).filter((c) => c.sourcePath.endsWith(".ts"));
      expect(code.length).toBeGreaterThan(0);
      for (const c of code) expect(c.sourcePath.startsWith(BUNDLED_TEMPLATES_DIR)).toBe(false);
    }
    const style = mergeStyle(resolved.style, undefined);
    if (!style) throw new Error("no style");
    return composeDocument(doc, resolved, style, new Map(), path.dirname(file), workDir).tex;
  } catch (err) {
    return `ERROR: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    sandbox.close();
  }
}

/** The copies' folders written as the bundled ones. */
function unify(tex: string): string {
  return tex
    .replaceAll(path.join(userDir, "basecopy"), path.join(BUNDLED_TEMPLATES_DIR, "base"))
    .replaceAll(path.join(userDir, "examples"), path.join(BUNDLED_TEMPLATES_DIR, "examples"))
    .replaceAll(path.join(userDir, "report"), path.join(BUNDLED_TEMPLATES_DIR, "report"))
    .replaceAll(path.join(userDir, "acme"), path.join(E2E_TEMPLATES, "acme"));
}

/** The acme template draws its SVG logo with rsvg-convert, which CI runners lack. */
const hasRsvg = spawnSync("rsvg-convert", ["--version"]).status === 0;
const needsRsvg = (file: string) => /^template:\s*acme\b/m.test(fs.readFileSync(file, "utf8"));

const usesKit = (file: string) => /^use:/m.test(fs.readFileSync(file, "utf8"));

async function compare(file: string): Promise<void> {
  const bundled = await latex(file, "bundled");
  const copies = await latex(file, "copies");
  if (usesKit(file) && !RUNS_KIT_CODE) {
    for (const tex of [bundled, copies]) expect(tex).toBe(`ERROR: ${CONSULTING_NEEDS_NODE_26}`);
    return;
  }
  expect(bundled).not.toMatch(/^ERROR/);
  expect(unify(copies)).toBe(bundled);
}

/**
 * A document with the example of every component of `examples` and, on Node 26 or later,
 * of the consulting kit.
 */
async function examplesDocument(): Promise<string> {
  const use = RUNS_KIT_CODE ? ["consulting"] : [];
  const catalog = loadCatalog({ userTemplatesDir: E2E_TEMPLATES });
  const resolved = await resolveTemplate("examples", catalog.templates, {
    kits: catalog.kits,
    use: parseUse(use),
  });
  const examples = Object.values(resolved.components).flatMap(({ example, def }) => {
    const text = example ?? def.meta.example;
    return text === undefined ? [] : [text.trim()];
  });
  expect(examples.length).toBeGreaterThan(20);
  const file = path.join(root, "examples.md");
  // What `code`'s example reads.
  fs.mkdirSync(path.join(root, "deploy"));
  const lines = Array.from({ length: 45 }, (_, i) => `    # line ${i + 1};`);
  fs.writeFileSync(path.join(root, "deploy", "nginx.conf"), `${lines.join("\n")}\n`);
  fs.writeFileSync(
    file,
    `---\ntemplate: examples\n${use.length > 0 ? `use: [${use}]\n` : ""}title: Every example\n---\n\n${examples.join("\n\n")}\n`,
  );
  return file;
}

describe("restricted components give the same LaTeX as in-process ones", () => {
  const fixtures = fs
    .readdirSync(E2E)
    .filter((f) => f.endsWith(".md") && f !== "invalid-document.md")
    .map((f) => path.join(E2E, f));

  const runnable = fixtures.filter((file) => hasRsvg || !needsRsvg(file));
  const withoutRsvg = fixtures.filter((file) => !runnable.includes(file));

  it.each(runnable)("%s", async (file) => {
    await compare(file);
  });

  if (withoutRsvg.length > 0) {
    it.skip.each(withoutRsvg)("%s (needs rsvg-convert)", async (file) => {
      await compare(file);
    });
  }

  it("the example of every component", async () => {
    await compare(await examplesDocument());
  });

  it("the invalid fixture fails with the same message", async () => {
    const file = path.join(E2E, "invalid-document.md");
    const bundled = await latex(file, "bundled");
    const copies = await latex(file, "copies");
    expect(unify(copies)).toBe(bundled);
  });
});

describe("a page layout of a kit and a part that a project redraws", () => {
  const LAYOUT = `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "document", description: "D", acceptsChildren: true };
export const render = (_p, _c, ctx, element) => {
  const { letterhead, footer } = element.parts;
  return [element.componentPreamble, letterhead, "DRUCKFORM_BODY", footer, process.pid].join("\\n");
};
`;
  const part = (name: string, latex: string) => `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "${name}", description: "P", form: "part", acceptsChildren: false };
export const preamble = "%${name}";
export const render = (_p, _c, ctx) => ${latex} + "|" + process.pid;
`;
  const LOGO = '"<" + ctx.asset("logo.pdf") + ">" + ctx.frontmatter.from';

  /** The LaTeX without process ids, and how many processes wrote it. */
  async function compose(where: "in-process" | "restricted") {
    const dir = path.join(root, "letter");
    const kits = path.join(dir, "kits");
    const project = path.join(dir, "project");
    writeKit(kits, "letter", "@x/letter", {
      "templates/default/template.yaml": "name: t\nextends: base\n",
      "templates/default/components/document.ts": LAYOUT,
      "templates/default/components/letterhead.ts": part("letterhead", '"NEUTRAL"'),
      "templates/default/components/footer.ts": part("footer", '"FOOT"'),
    });
    writeFiles(project, {
      "druckform.yaml": "",
      "templates/acme/template.yaml": 'name: acme\nextends: "@x/letter"\n',
      "templates/acme/logo.pdf": "logo",
      "templates/acme/components/letterhead.ts": part("letterhead", LOGO),
    });
    const catalog = loadCatalog({ kitDirs: [kits], projectFrom: project });
    const sandbox =
      where === "restricted"
        ? Sandbox.fromCatalog(catalog, "granted")
        : new Sandbox({ bundledDirs: [BUNDLED_TEMPLATES_DIR, dir], kits: [], mode: "none" });
    sandboxes.push(sandbox);
    const resolved = await resolveTemplate("acme", catalog.templates, {
      kits: catalog.kits,
      ...(catalog.project ? { project: catalog.project } : {}),
      sandbox,
    });
    const style = mergeStyle(resolved.style, undefined);
    if (!style) throw new Error("no style");
    const doc = parseMarkdownString("---\nfrom: Corner\n---\n\nText");
    const { tex } = composeDocument(doc, resolved, style, new Map(), project, workDir);
    const pids = new Set<string>();
    const text = tex.replace(/(?<=\||\n)\d+(?=\n|$)/g, (pid) => {
      pids.add(pid);
      return "PID";
    });
    return { text, processes: pids.size, logo: path.join(project, "templates/acme/logo.pdf") };
  }

  it.skipIf(!RUNS_KIT_CODE)("give the same LaTeX from two restricted processes", async () => {
    const restricted = await compose("restricted");
    const inProcess = await compose("in-process");
    expect(restricted.processes).toBe(2);
    expect(inProcess.processes).toBe(1);
    expect(restricted.text).toContain(
      `%footer\n%letterhead\n<${restricted.logo}>Corner|PID\nText\nFOOT|PID\nPID`,
    );
    expect(restricted.text).toBe(inProcess.text);
  });
});
