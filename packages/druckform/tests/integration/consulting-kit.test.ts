import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Most tests read the composed LaTeX instead of compiling it.
const composed = vi.hoisted(() => ({ tex: "" }));
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn((texPath: string) => {
    composed.tex = fs.readFileSync(texPath, "utf8");
    return { ok: true, log: "" };
  }),
}));

import { componentsCommand } from "../../src/commands/components.js";
import { doctorCommand } from "../../src/commands/doctor.js";
import { lintCommand } from "../../src/commands/lint.js";
import { previewComponentCommand } from "../../src/commands/preview-component.js";
import { renderCommand } from "../../src/commands/render.js";
import { templatesCommand } from "../../src/commands/templates.js";
import { runTectonic } from "../../src/latex/tectonic.js";
import type {
  ComponentsContract,
  LintContract,
  RenderContract,
  TemplatesContract,
} from "../../src/sdk/types.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

const hasPdfTools = ["tectonic --version", "pdftotext -v"].every((command) => {
  const [tool = "", ...args] = command.split(" ");
  return spawnSync(tool, args).status === 0;
});
const PACKAGE_DIR = path.resolve(import.meta.dirname, "../..");
const BUNDLED_KITS = path.join(PACKAGE_DIR, "kits");
const FIXTURE_KITS = path.resolve(import.meta.dirname, "../fixtures/kits");
const CONSULTING = "@druckform/consulting-kit";
const COMPONENTS = [
  "appendix",
  "evidence",
  "exec-summary",
  "finding",
  "findings-summary",
  "impact",
  "recommendation",
];

const E2E_FIXTURES = path.resolve(import.meta.dirname, "../../../../tests/e2e/fixtures");
// Saved before the components moved from the template to the kit.
const SNAPSHOT = path.resolve(import.meta.dirname, "../unit/__snapshots__/consulting-document.tex");
const BODY = fs
  .readFileSync(path.join(E2E_FIXTURES, "consulting-document.md"), "utf8")
  .replace(/^---\n[\s\S]*?\n---\n/, "");

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-consulting-"));
  fs.cpSync(path.join(E2E_FIXTURES, "assets"), path.join(root, "assets"), { recursive: true });
  composed.tex = "";
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  fs.rmSync(root, { recursive: true, force: true });
});

/** Runs a command with --json and returns its output and exit code. */
async function run<T>(command: () => void | Promise<void>): Promise<{ out: T; code: number }> {
  let written = "";
  let code = 0;
  const write = vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    written += String(s);
    return true;
  });
  const stopped = new Error("exit");
  const exit = vi.spyOn(process, "exit").mockImplementation((n) => {
    code = Number(n ?? 0);
    throw stopped;
  });
  try {
    await command();
  } catch (err) {
    if (err !== stopped) throw err;
  } finally {
    write.mockRestore();
    exit.mockRestore();
  }
  return { out: JSON.parse(written) as T, code };
}

/** Writes a document; without `body`, the consulting document of the e2e tests. */
function writeDoc(frontmatter: string, body = BODY): string {
  const file = path.join(root, "doc.md");
  fs.writeFileSync(file, `---\n${frontmatter}\ntitle: E2E Consulting Assessment\n---\n${body}`);
  return file;
}

/** Writes the user template `mine`. */
function writeTemplate(yaml: string, files: Record<string, string> = {}): void {
  process.env.DRUCKFORM_TEMPLATES_DIR = path.join(root, "templates");
  writeFiles(path.join(root, "templates/mine"), {
    "template.yaml": `name: mine\n${yaml}\n`,
    ...files,
  });
}

interface DocOpts {
  template?: string;
  kitDirs?: string[];
  strict?: boolean;
}

const render = (file: string, { template, ...options }: DocOpts = {}) =>
  run<RenderContract>(() =>
    renderCommand(template, undefined, file, root, path.join(root, "out.pdf"), true, options),
  );
const lint = (file: string, { template, strict, ...options }: DocOpts = {}) =>
  run<LintContract>(() => lintCommand(template, file, undefined, true, strict ?? false, options));
const doctor = (template: string, options: { use?: string; kitDirs?: string[] } = {}) =>
  run<LintContract>(() => doctorCommand(template, true, options));

const FINDING = '\n:::finding{severity=high id=F-01 title="Leaked key"}\nBody\n:::\n';
const LEGACY_WARNING = {
  severity: "warning",
  component: "template",
  message: expect.stringContaining("`use: [consulting]`"),
};

describe("the consulting document keeps its LaTeX", () => {
  it("with template: consulting, and gets one warning", async () => {
    const file = writeDoc("template: consulting");
    const { out } = await render(file);
    expect(out.status).toBe("ok");
    await expect(composed.tex).toMatchFileSnapshot(SNAPSHOT);
    expect(out.warnings).toEqual([LEGACY_WARNING]);

    const linted = await lint(file);
    expect(linted).toMatchObject({ code: 0, out: { ok: true } });
    expect(linted.out.findings).toEqual([LEGACY_WARNING]);
    expect((await lint(file, { strict: true })).code).toBe(1);
  });

  it.each(["base", "consulting"])("with template: %s and use:, without a warning", async (name) => {
    const file = writeDoc(`template: ${name}\nuse: [consulting]`);
    const { out } = await render(file);
    expect(out.status).toBe("ok");
    await expect(composed.tex).toMatchFileSnapshot(SNAPSHOT);
    expect(out.warnings).toBeUndefined();
    expect((await lint(file)).out).toMatchObject({ ok: true, findings: [] });
  });
});

describe("template: consulting", () => {
  it("gives its kit the prefix that the document chooses", async () => {
    const file = writeDoc(
      "template: consulting\nuse: [{ kit: consulting, prefix: c }]",
      `${FINDING.replace("finding", "c-finding")}\nSee :ref[F-01]{kind=c-finding}.\n`,
    );
    const { out } = await render(file);
    expect(out).toMatchObject({ status: "ok" });
    expect(out.warnings).toBeUndefined();
    expect(composed.tex).toContain("\\ref{c-finding:F-01}");
    const plain = await render(
      writeDoc("template: consulting\nuse: [{ kit: consulting, prefix: c }]", FINDING),
    );
    expect(plain.out.error?.summary).toContain("`:::c-finding`");
  });

  it("works with other kits", async () => {
    const kitDirs = [BUNDLED_KITS, FIXTURE_KITS];
    const prefixed = writeDoc(
      'template: consulting\nuse: [{ kit: "@fixture/alpha-kit", prefix: a }]',
      `${FINDING}\n:::a-finding{id=F-02 title=Alpha}\nBody\n:::\n`,
    );
    expect((await render(prefixed, { kitDirs })).out).toMatchObject({
      status: "ok",
      warnings: [LEGACY_WARNING],
    });
    const clash = writeDoc('template: consulting\nuse: ["@fixture/alpha-kit"]', FINDING);
    expect((await render(clash, { kitDirs })).out.error?.summary).toContain(
      `Kits '${CONSULTING}' and '@fixture/alpha-kit' both define`,
    );
  });

  it("is listed and described as before", async () => {
    const templates = await run<TemplatesContract>(() => templatesCommand(true));
    expect(templates.out.templates).toContainEqual(
      expect.objectContaining({ name: "consulting", extends: "base", origin: "bundled" }),
    );
    const components = await run<ComponentsContract>(() => componentsCommand("consulting", true));
    expect(components.out.error).toBeUndefined();
    const ofKit = components.out.components.filter((c) => c.kit === CONSULTING);
    expect(ofKit.map((c) => c.name).sort()).toEqual(COMPONENTS);
  });

  it("is healthy", async () => {
    for (const use of [undefined, "consulting"]) {
      expect(await doctor("consulting", use ? { use } : {})).toEqual({
        code: 0,
        out: { schemaVersion: "1", ok: true, findings: [] },
      });
    }
  });

  it("is healthy together with another kit", async () => {
    writeKit(path.join(root, "kits"), "extra", "@acme/extra-kit", {
      "components/extra.component.yaml": componentYaml("extra"),
    });
    const { out } = await doctor("consulting", {
      use: "@acme/extra-kit",
      kitDirs: [BUNDLED_KITS, path.join(root, "kits")],
    });
    expect(out).toMatchObject({ ok: true, findings: [] });
  });

  it("previews a component", async () => {
    const { out } = await run<RenderContract>(() =>
      previewComponentCommand(
        "consulting",
        "impact",
        undefined,
        "Body",
        undefined,
        path.join(root, "p.pdf"),
        true,
        false,
      ),
    );
    expect(out.status).toBe("ok");
    expect(composed.tex).toContain("\\druckfindingpart{Impact}");
  });
});

describe("user templates", () => {
  it("that extend consulting have its components", async () => {
    writeTemplate("extends: consulting");
    const { out } = await render(writeDoc("template: mine", FINDING));
    expect(out).toMatchObject({ status: "ok", warnings: [LEGACY_WARNING] });
    expect(out.warnings?.[0]?.message).toContain("'mine'");
    expect(composed.tex).toContain("Leaked key");
    expect((await doctor("mine")).out).toMatchObject({ ok: true, findings: [] });
  });

  it("that extend consulting redraw a component with overrides", async () => {
    writeTemplate(
      `extends: consulting\noverrides: { consulting: { impact: { source: impact.yaml } } }`,
      {
        "impact.yaml":
          'name: impact\ndescription: d\nparams: {}\nslots: { children: true }\nemits: "MYIMPACT {{children}}"\n',
      },
    );
    await render(writeDoc("template: mine", "\n:::impact\nBody\n:::\n"));
    expect(composed.tex).toContain("MYIMPACT");
    expect((await doctor("mine")).out).toMatchObject({ ok: true, findings: [] });
  });

  it("that extend consulting are healthy when they override a kit that clashes with it", async () => {
    writeTemplate(
      'extends: consulting\noverrides: { "@fixture/alpha-kit": { finding: { defaults: { title: None } } } }',
    );
    const { out } = await doctor("mine", { kitDirs: [BUNDLED_KITS, FIXTURE_KITS] });
    expect(out).toMatchObject({ ok: true, findings: [] });
  });

  it("cannot activate a kit with legacyUse", async () => {
    writeTemplate("extends: base\nlegacyUse: [consulting]");
    const { out } = await render(writeDoc("template: mine", FINDING));
    expect(out.error?.summary).toContain(`part of ${CONSULTING}: add \`use: [consulting]\``);
    const empty = await render(writeDoc("template: mine", "\nText\n"));
    expect(empty.out.status).toBe("ok");
    expect(empty.out.warnings).toBeUndefined();
    expect((await doctor("mine")).out.ok).toBe(true);
  });

  it("named consulting replace the bundled one", async () => {
    writeTemplate("extends: base");
    writeFiles(path.join(root, "templates/mine"), {
      "template.yaml": "name: consulting\nextends: base\nlegacyUse: [consulting]\n",
    });
    const { out } = await render(writeDoc("template: consulting", "\nText\n"));
    expect(out.status).toBe("ok");
    expect(out.warnings).toBeUndefined();
  });
});

describe("one document with templates from two kits", () => {
  // The second template draws `finding` itself.
  const PLAIN = "@fixture/styled-kit";
  const BRAND = "@acme/brand-kit";
  let file: string;
  let kitDirs: string[];
  beforeEach(() => {
    kitDirs = [BUNDLED_KITS, FIXTURE_KITS, path.join(root, "kits")];
    writeKit(path.join(root, "kits"), "brand", BRAND, {
      "templates/brand/template.yaml": `name: brand\nextends: base\noverrides: { "${CONSULTING}": { finding: { source: finding.component.yaml } } }\n`,
      "templates/brand/finding.component.yaml": [
        "name: finding",
        "description: A finding in the brand's look.",
        "ref: finding",
        "params:",
        "  severity: { type: string, required: true }",
        "  id: { type: string, required: true }",
        "  title: { type: string, required: true }",
        "slots: { children: true }",
        "preamble: |",
        "  \\makeatletter\\newcommand{\\brandlabel}[1]{\\def\\@currentlabel{#1}}\\makeatother",
        "emits: |",
        "  \\par BRANDFINDING \\textbf{{{title}}}\\begingroup\\brandlabel{{{id}}}\\label{{{label}}}\\endgroup",
        "  \\addcontentsline{fnd}{finding}{\\protect\\findingentry{{{id}}}{{{severity}}}{{{title}}}}",
        "  {{children}}",
        "",
      ].join("\n"),
    });
    file = writeDoc(
      "use: [consulting]",
      `\n::findings-summary\n\n::pagebreak\n${FINDING}\nRemediation for :ref[F-01]{kind=finding} follows.\n`,
    );
  });

  it("composes with both", async () => {
    for (const template of [PLAIN, BRAND]) {
      const { out } = await render(file, { template, kitDirs });
      expect(out).toMatchObject({ status: "ok" });
      expect(out.warnings).toBeUndefined();
      expect(composed.tex).toContain("\\label{finding:F-01}");
      expect(composed.tex).toContain("\\ref{finding:F-01}");
      expect(composed.tex.includes("BRANDFINDING")).toBe(template === BRAND);
      expect((await lint(file, { template, kitDirs })).out.findings).toEqual([]);
    }
  });

  it.skipIf(!hasPdfTools).each([PLAIN, BRAND])(
    "compiles with %s",
    async (template) => {
      const actual = await vi.importActual<typeof import("../../src/latex/tectonic.js")>(
        "../../src/latex/tectonic.js",
      );
      vi.mocked(runTectonic).mockImplementationOnce(actual.runTectonic);
      const { out } = await render(file, { template, kitDirs });
      expect(out.error).toBeUndefined();
      const page = (n: number) =>
        execFileSync("pdftotext", ["-f", `${n}`, "-l", `${n}`, path.join(root, "out.pdf"), "-"], {
          encoding: "utf8",
        });
      // The summary has the first page to itself.
      expect(page(1)).toContain("Findings Summary");
      expect(page(1)).toMatch(/F-01[\s\S]*Leaked key/);
      expect(page(2)).toContain("Leaked key");
      expect(page(2)).toContain("Remediation for F-01 follows");
      expect(page(2).includes("BRANDFINDING")).toBe(template === BRAND);
    },
    120_000,
  );
});

describe("the npm package", () => {
  function packedFiles(): string[] {
    const [packed] = JSON.parse(
      execFileSync("npm", ["pack", "--dry-run", "--json"], { cwd: PACKAGE_DIR, encoding: "utf8" }),
    ) as Array<{ files: Array<{ path: string }> }>;
    return packed?.files.map((f) => f.path) ?? [];
  }

  it("contains the kit", () => {
    expect(packedFiles()).toEqual(
      expect.arrayContaining([
        "kits/consulting/package.json",
        "kits/consulting/kit.yaml",
        "kits/consulting/components/finding.ts",
        "templates/consulting/template.yaml",
      ]),
    );
  });

  // An interrupted run leaves them behind, and npm fails when one disappears while it packs.
  it("leaves out the scratch files of the TypeScript component loader", () => {
    const scratch = ["templates/base", "kits/consulting"].map((dir) =>
      path.join(PACKAGE_DIR, dir, `components/.druckform-tmp-${process.pid}-pack-test.mjs`),
    );
    try {
      for (const file of scratch) fs.writeFileSync(file, "");
      expect(packedFiles().filter((file) => file.includes(".druckform-tmp-"))).toEqual([]);
    } finally {
      for (const file of scratch) fs.rmSync(file, { force: true });
    }
  });
});
