import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/latex/tectonic.js", () => ({ runTectonic: () => ({ ok: true, log: "" }) }));
// The diagram tools are faked; esbuild needs the rest of child_process.
vi.mock("node:child_process", async (importActual) => ({
  ...(await importActual<typeof import("node:child_process")>()),
  spawnSync: vi.fn(),
}));

import { spawnSync } from "node:child_process";
import { previewComponentCommand } from "../../src/commands/preview-component.js";
import { renderCommand } from "../../src/commands/render.js";
import type { RenderContract } from "../../src/sdk/types.js";
import { run } from "../helpers/run-command.js";
import { writeFiles } from "../helpers/temp-kit.js";

const OK = { status: 0, stdout: "", stderr: "" };
let root: string;
let missingTool: string | undefined;
let brokenSvg = false;
beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-theme-")));
  missingTool = undefined;
  brokenSvg = false;
  vi.mocked(spawnSync).mockImplementation(((cmd: string, args: string[]) => {
    if (cmd === missingTool) {
      return { status: null, error: Object.assign(new Error("x"), { code: "ENOENT" }) };
    }
    if (cmd === "mmdc") {
      const text = fs.readFileSync(args[args.indexOf("-i") + 1] as string, "utf8");
      if (text.includes("BROKEN")) return { ...OK, status: 1, stderr: "Parse error" };
      fs.writeFileSync(args[args.indexOf("-o") + 1] as string, "<svg/>");
    }
    if (cmd === "rsvg-convert" && brokenSvg) return { ...OK, status: 1, stderr: "Bad SVG" };
    if (cmd === "java") {
      const text = fs.readFileSync(args.at(-1) as string, "utf8");
      if (text.includes("BROKEN")) return { ...OK, status: 200, stderr: "Syntax Error?" };
    }
    return OK;
  }) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const MERMAID = "tokens: {}\ndiagrams: { mermaid: { themeVariablesRef: theme.file } }\n";
const PLANTUML = "tokens: {}\ndiagrams: { plantuml: { skinRef: theme.file } }\n";
const DIAGRAMS = "```mermaid\na\n```\n\n```plantuml\nb\n```\n";

/** Renders a document with both diagrams; `style` is the path for --style. */
function render(style?: string, text = DIAGRAMS) {
  writeFiles(root, { "p/doc.md": text });
  const out = path.join(root, "out.pdf");
  return run<RenderContract>(() =>
    renderCommand(undefined, style, path.join(root, "p/doc.md"), path.join(root, "p"), out, true),
  );
}

function expectError(
  result: { out: RenderContract; code: number },
  component: string,
  message: string,
) {
  expect(result).toMatchObject({ code: 1, out: { status: "error", pdf: null } });
  expect(result.out.error?.findings).toEqual([
    { severity: "error", component, message: expect.stringMatching(message) },
  ]);
  expect(result.out.error?.summary).toBe(result.out.error?.findings[0]?.message);
}

describe.each([
  ["mermaid", MERMAID, "{}"],
  ["plantuml", PLANTUML, "skinparam monochrome true\n"],
])("a theme file for %s", (_, style, valid) => {
  const theme = () => path.join(root, "p/theme.file");
  const option = () => path.join(root, "p/style.yaml");

  it("that exists is used", async () => {
    writeFiles(root, { "p/style.yaml": style, "p/theme.file": valid });
    expect((await render(option())).out.status).toBe("ok");
  });

  it.each([
    ["--style", { "p/style.yaml": style }, true],
    ["the project's style", { "p/druckform.yaml": "style: style.yaml", "p/style.yaml": style }],
    [
      "the template's style",
      {
        "p/druckform.yaml": "template: acme",
        "p/templates/acme/template.yaml": `name: acme\nextends: base\nstyle:\n${style.replace(/^/gm, "  ")}`,
      },
    ],
  ])("that is missing is a finding, named by %s", async (_source, files, viaOption = false) => {
    writeFiles(root, files);
    const result = await render(viaOption ? option() : undefined);
    expectError(result, "style", `'${theme()}' does not exist`);
  });

  it("that is a folder is a finding", async () => {
    writeFiles(root, { "p/style.yaml": style, "p/theme.file/x": "" });
    expectError(await render(option()), "style", `'${theme()}' cannot be read`);
  });

  it("outside the style's folder is a finding", async () => {
    writeFiles(root, { "p/style.yaml": style.replace("theme.file", "../theme.file") });
    expectError(await render(option()), "style", "\\.\\./theme\\.file");
  });
});

describe("an invalid theme file for mermaid", () => {
  it.each(["{", "[]", "null", '"x"'])("%s is a finding", async (text) => {
    writeFiles(root, { "p/style.yaml": MERMAID, "p/theme.file": text });
    const result = await render(path.join(root, "p/style.yaml"));
    expectError(result, "style", `'${path.join(root, "p/theme.file")}' is not valid`);
  });
});

describe("a diagram that cannot be rendered is a finding", () => {
  const fence = (language: string, text = "x") => `\`\`\`${language}\n${text}\n\`\`\`\n`;

  it.each([
    ["mermaid", "mmdc"],
    ["mermaid", "rsvg-convert"],
    ["plantuml", "java"],
    ["plantuml", "rsvg-convert"],
  ])("%s without %s", async (language, tool) => {
    missingTool = tool;
    const result = await render(undefined, fence(language));
    expectError(result, language, `^'${tool}.*' not found — install it`);
  });

  it.each([
    ["mermaid", "^mermaid rendering failed: Parse error$"],
    ["plantuml", "^PlantUML rendering failed: Syntax Error\\?$"],
  ])("%s with a mistake in it", async (language, message) => {
    expectError(await render(undefined, fence(language, "BROKEN")), language, message);
  });

  it.each(["mermaid", "plantuml"])("%s whose SVG cannot be converted", async (language) => {
    brokenSvg = true;
    const result = await render(undefined, fence(language));
    expectError(result, language, "^SVG→PDF conversion failed: Bad SVG$");
  });

  it("in preview-component", async () => {
    const result = await run<RenderContract>(() =>
      previewComponentCommand(
        "base",
        "infobox",
        '{"title":"x"}',
        fence("plantuml", "BROKEN"),
        undefined,
        path.join(root, "out.pdf"),
        true,
        false,
      ),
    );
    expectError(result, "plantuml", "^PlantUML rendering failed: ");
  });
});
