import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Nothing here reaches LaTeX.
vi.mock("../../src/latex/tectonic.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/latex/tectonic.js")>()),
  runTectonic: vi.fn().mockReturnValue({ ok: true, log: "" }),
}));

import { componentsCommand } from "../../src/commands/components.js";
import { lintCommand } from "../../src/commands/lint.js";
import { previewComponentCommand } from "../../src/commands/preview-component.js";
import { renderCommand } from "../../src/commands/render.js";
import { kitCheck } from "../../src/kit/author/check.js";
import { DRUCKFORM_VERSION } from "../../src/kit/install/check.js";
import type { ComponentsContract, LintContract, RenderContract } from "../../src/sdk/types.js";
import { run } from "../helpers/run-command.js";
import { componentYaml, writeFiles } from "../helpers/temp-kit.js";

const IN_TEXT = "'letterhead' is a part of the page layout and can't be used in the text";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-part-")));
  writeFiles(root, {
    "druckform.yaml": "",
    "templates/acme/template.yaml": "name: acme\nextends: base\n",
    "templates/acme/components/letterhead.component.yaml": componentYaml(
      "letterhead",
      "form: part\n",
    ),
  });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function document(text: string): string {
  writeFiles(root, { "letter.md": `# Letter\n\n${text}\n` });
  return path.join(root, "letter.md");
}

const lint = (text: string, options = {}) =>
  run<LintContract>(() => lintCommand("acme", document(text), undefined, true, false, options));

const render = (text: string, options = {}) =>
  run<RenderContract>(() =>
    renderCommand(
      "acme",
      undefined,
      document(text),
      root,
      path.join(root, "out.pdf"),
      true,
      options,
    ),
  );

describe("a part of the page layout", () => {
  it.each([
    ":::letterhead\nx\n:::",
    "::letterhead",
    "::letterhead{size=big}",
    "a :letterhead[x] b",
  ])("is rejected by lint and render in a document: %j", async (text) => {
    const findings = [
      { severity: "error", component: "letterhead", message: IN_TEXT, file: "letter.md", line: 3 },
    ];
    const linted = await lint(text);
    expect(linted.code).toBe(1);
    expect(linted.out.findings).toEqual(findings);
    const rendered = await render(text);
    expect(rendered.code).toBe(1);
    expect(rendered.out.error).toEqual({ summary: IN_TEXT, findings });
  });

  it("is rejected in an included file, with that file and line", async () => {
    writeFiles(root, { "more.md": "Text\n\n::letterhead\n" });
    const at = { message: IN_TEXT, file: "more.md", line: 3 };
    expect((await lint("::include[more.md]")).out.findings).toMatchObject([at]);
    expect((await render("::include[more.md]")).out.error?.findings).toMatchObject([at]);
  });

  it.each(["::letterhead{audience=internal}", "a :letterhead[x]{audience=internal} b"])(
    "is skipped while it is hidden: %s",
    async (text) => {
      expect((await lint(text)).out).toMatchObject({ ok: true, findings: [] });
      expect((await render(text)).out.status).toBe("ok");
      const internal = { profile: "internal" };
      expect((await lint(text, internal)).out.findings).toMatchObject([{ message: IN_TEXT }]);
      expect((await render(text, internal)).out.error?.summary).toBe(IN_TEXT);
    },
  );

  it("does not keep lint from checking what is inside it", async () => {
    const { out } = await lint("::::letterhead\n:::nosuch\nx\n:::\n::::");
    expect(out.findings.map((f) => f.component).sort()).toEqual(["letterhead", "nosuch"]);
  });

  it("does not disturb a document that does not name it", async () => {
    expect((await lint("Text")).out).toMatchObject({ ok: true, findings: [] });
    expect((await render("Text")).out.status).toBe("ok");
  });

  it("is listed by druck components with the form 'part'", async () => {
    const { out } = await run<ComponentsContract>(() =>
      componentsCommand("acme", true, { cwd: root }),
    );
    expect(out.components.find((c) => c.name === "letterhead")).toMatchObject({
      form: "part",
      acceptsChildren: false,
    });
  });

  it("is refused by preview-component like 'document'", async () => {
    const preview = (name: string) =>
      run<RenderContract>(() =>
        previewComponentCommand(
          "acme",
          name,
          undefined,
          undefined,
          undefined,
          path.join(root, "out.pdf"),
          true,
          false,
          { cwd: root },
        ),
      );
    const part = await preview("letterhead");
    const shell = await preview("document");
    expect(part.code).toBe(1);
    expect(part.out.error?.summary).toMatch(/^'letterhead' is a part of the page layout; preview/);
    expect({ ...part.out, error: { ...part.out.error, summary: "" } }).toEqual({
      ...shell.out,
      error: { ...shell.out.error, summary: "" },
    });
  });

  it("is an error of druck kit check among a kit's components", async () => {
    const kit = path.join(root, "kit");
    const version = DRUCKFORM_VERSION.split(".").slice(0, 2).join(".");
    writeFiles(kit, {
      "package.json": JSON.stringify({ name: "acme-kit", druckform: { versions: [version] } }),
      "components/letterhead.component.yaml": componentYaml("letterhead", "form: part\n"),
    });
    const report = await kitCheck({ dir: kit, noRender: true });
    expect(report.errors).toEqual([
      expect.stringMatching(/^Kit 'acme-kit' cannot define 'letterhead'/),
    ]);
  });
});
