import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import {
  addConsultingKit,
  CONSULTING_NEEDS_NODE_26,
  RUNS_KIT_CODE,
} from "../helpers/consulting-kit.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

const hasPdfTools = ["tectonic --version", "pdftotext -v"].every((command) => {
  const [tool = "", ...args] = command.split(" ");
  return spawnSync(tool, args).status === 0;
});
const PACKAGE_DIR = path.resolve(import.meta.dirname, "../..");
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
// Saved when the kit was still bundled with druckform.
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

/** Writes the project template `mine`; `root` becomes a project. */
function writeTemplate(yaml: string, files: Record<string, string> = {}): void {
  writeFiles(root, { "druckform.yaml": "" });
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
  run<LintContract>(() => doctorCommand(template, true, { cwd: root, ...options }));

const FINDING = '\n:::finding{severity=high id=F-01 title="Leaked key"}\nBody\n:::\n';

describe("without the kit added", () => {
  it("template: consulting is an unknown template", async () => {
    const file = writeDoc("template: consulting", FINDING);
    const { out, code } = await render(file);
    expect(code).toBe(1);
    expect(out.error?.summary).toBe("Template not found: 'consulting'");
    const templates = await run<TemplatesContract>(() => templatesCommand(true));
    expect(templates.out.templates.map((t) => t.name)).not.toContain("consulting");
  });

  it("use: [consulting] names a kit that is not available", async () => {
    const { out, code } = await render(writeDoc("use: [consulting]", FINDING));
    expect(code).toBe(1);
    expect(out.error?.summary).toContain(
      "Kit 'consulting' is not available. No kits are available.",
    );
  });
});

describe("with the kit added for this user", () => {
  // Its own druckform home, so the tests above see none.
  const testHome = process.env.DRUCKFORM_HOME;
  let home: string;
  beforeAll(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-consulting-home-"));
    process.env.DRUCKFORM_HOME = home;
    await addConsultingKit({ global: true, cwd: home });
  });
  afterAll(() => {
    process.env.DRUCKFORM_HOME = testHome;
    fs.rmSync(home, { recursive: true, force: true });
  });

  describe.skipIf(RUNS_KIT_CODE)("on Node below 26", () => {
    it("a document that uses it gets the Node 26 error", async () => {
      const { out, code } = await render(writeDoc("use: [consulting]"));
      expect(code).toBe(1);
      expect(out.error?.summary).toContain(CONSULTING_NEEDS_NODE_26);
      expect(runTectonic).not.toHaveBeenCalled();
    });

    it("a document that does not use it renders", async () => {
      const { out } = await render(writeDoc("template: base", "\nText\n"));
      expect(out.status).toBe("ok");
    });
  });

  describe.runIf(RUNS_KIT_CODE)("on Node 26", () => {
    // Rendered locally, as the tests do, an installed kit's LaTeX is not contained.
    const NOT_CONTAINED = [
      {
        severity: "warning",
        component: "document",
        message: `The kit '${CONSULTING}' is installed from outside druckform. Its LaTeX is not contained when rendering locally; render with --engine docker to contain it.`,
      },
    ];

    it("the consulting document keeps its LaTeX", async () => {
      const file = writeDoc("template: base\nuse: [consulting]");
      const { out } = await render(file);
      expect(out.status).toBe("ok");
      await expect(composed.tex).toMatchFileSnapshot(SNAPSHOT);
      expect(out.warnings).toEqual(NOT_CONTAINED);
      expect((await lint(file)).out).toMatchObject({ ok: true, findings: [] });
    });

    it("gives the kit the prefix that the document chooses", async () => {
      const file = writeDoc(
        "use: [{ kit: consulting, prefix: c }]",
        `${FINDING.replace("finding", "c-finding")}\nSee :ref[F-01]{kind=c-finding}.\n`,
      );
      const { out } = await render(file);
      expect(out).toMatchObject({ status: "ok" });
      expect(out.warnings).toEqual(NOT_CONTAINED);
      expect(composed.tex).toContain("\\ref{c-finding:F-01}");
      const plain = await render(writeDoc("use: [{ kit: consulting, prefix: c }]", FINDING));
      expect(plain.out.error?.summary).toContain("`:::c-finding`");
    });

    it("works with other kits", async () => {
      const kitDirs = [FIXTURE_KITS];
      const prefixed = writeDoc(
        'use: [consulting, { kit: "@fixture/alpha-kit", prefix: a }]',
        `${FINDING}\n:::a-finding{id=F-02 title=Alpha}\nBody\n:::\n`,
      );
      expect((await render(prefixed, { kitDirs })).out).toMatchObject({ status: "ok" });
      const clash = writeDoc('use: [consulting, "@fixture/alpha-kit"]', FINDING);
      expect((await render(clash, { kitDirs })).out.error?.summary).toContain(
        `Kits '${CONSULTING}' and '@fixture/alpha-kit' both define`,
      );
    });

    it("lists its components", async () => {
      const components = await run<ComponentsContract>(() =>
        componentsCommand("base", true, { use: "consulting" }),
      );
      expect(components.out.error).toBeUndefined();
      const ofKit = components.out.components.filter((c) => c.kit === CONSULTING);
      expect(ofKit.map((c) => c.name).sort()).toEqual(COMPONENTS);
    });

    it("is healthy", async () => {
      expect(await doctor("base", { use: "consulting" })).toEqual({
        code: 0,
        out: { schemaVersion: "1", ok: true, findings: [] },
      });
    });

    it("is healthy together with another kit", async () => {
      writeKit(path.join(root, "kits"), "extra", "@acme/extra-kit", {
        "components/extra.component.yaml": componentYaml("extra"),
      });
      const { out } = await doctor("base", {
        use: "consulting,@acme/extra-kit",
        kitDirs: [path.join(root, "kits")],
      });
      expect(out).toMatchObject({ ok: true, findings: [] });
    });

    it("previews a component", async () => {
      const { out } = await run<RenderContract>(() =>
        previewComponentCommand(
          "base",
          "impact",
          undefined,
          "Body",
          undefined,
          path.join(root, "p.pdf"),
          true,
          false,
          { use: "consulting" },
        ),
      );
      expect(out.status).toBe("ok");
      expect(composed.tex).toContain("\\druckfindingpart{Impact}");
    });

    it("a project template redraws a component of it with overrides", async () => {
      writeTemplate(
        `extends: base\noverrides: { consulting: { impact: { source: impact.yaml } } }`,
        {
          "impact.yaml":
            'name: impact\ndescription: d\nparams: {}\nslots: { children: true }\nemits: "MYIMPACT {{children}}"\n',
        },
      );
      // A project uses a kit added for this user when its kit list says so.
      writeFiles(root, { "druckform.yaml": `kits:\n  "${CONSULTING}": user\n` });
      await render(writeDoc("template: mine\nuse: [consulting]", "\n:::impact\nBody\n:::\n"));
      expect(composed.tex).toContain("MYIMPACT");
      expect((await doctor("mine")).out).toMatchObject({ ok: true, findings: [] });
    });

    describe("one document with templates from two kits", () => {
      // The second template draws `finding` itself.
      const PLAIN = "@fixture/styled-kit";
      const BRAND = "@acme/brand-kit";
      let file: string;
      let kitDirs: string[];
      beforeEach(() => {
        kitDirs = [FIXTURE_KITS, path.join(root, "kits")];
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
          expect(out.warnings).toEqual(NOT_CONTAINED);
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
            execFileSync(
              "pdftotext",
              ["-f", `${n}`, "-l", `${n}`, path.join(root, "out.pdf"), "-"],
              { encoding: "utf8" },
            );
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
  });
});

describe("the npm package", () => {
  function packedFiles(): string[] {
    const [packed] = JSON.parse(
      execFileSync("npm", ["pack", "--dry-run", "--json"], { cwd: PACKAGE_DIR, encoding: "utf8" }),
    ) as Array<{ files: Array<{ path: string }> }>;
    return packed?.files.map((f) => f.path) ?? [];
  }

  it("contains no kit", () => {
    const files = packedFiles();
    expect(files).toContain("templates/base/template.yaml");
    expect(files.filter((file) => file.startsWith("kits/"))).toEqual([]);
    expect(files.filter((file) => file.startsWith("templates/consulting/"))).toEqual([]);
  });

  // An interrupted run leaves them behind, and npm fails when one disappears while it packs.
  it("leaves out the scratch files of the TypeScript component loader", () => {
    const scratch = path.join(
      PACKAGE_DIR,
      "templates/base",
      `components/.druckform-tmp-${process.pid}-pack-test.mjs`,
    );
    try {
      fs.writeFileSync(scratch, "");
      expect(packedFiles().filter((file) => file.includes(".druckform-tmp-"))).toEqual([]);
    } finally {
      fs.rmSync(scratch, { force: true });
    }
  });
});
