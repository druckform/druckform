import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
const parentDir = path.join(FIXTURES, "ctxparent");
let template: ResolvedTemplate;

beforeAll(async () => {
  template = await resolveTemplate("ctxchild", loadAllTemplates(BUNDLED, FIXTURES));
});

describe("component context", () => {
  it("gives an inline component the folder of its own template", () => {
    const { tex } = composeDocument(
      parseMarkdownString("Hello :wh[] here"),
      template,
      style,
      new Map(),
      "/assets",
    );
    expect(tex).toContain(`WH=${parentDir}`);
  });

  it("gives a block element the folder of its own template", () => {
    const { tex } = composeDocument(
      parseMarkdownString("above\n\n---\n\nbelow"),
      template,
      style,
      new Map(),
      "/assets",
    );
    expect(tex).toContain(`HR=${parentDir}`);
  });

  it("keeps resolveSection relative to the file being rendered", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-ctx-"));
    fs.writeFileSync(path.join(dir, "index.md"), "# Root\n\n::include[part.md]\n");
    fs.writeFileSync(
      path.join(dir, "part.md"),
      "## Local {#local}\n\nSee :ref[#local]{kind=section}.\n",
    );
    const doc = await parseDocument(path.join(dir, "index.md"));
    const { tex } = composeDocument(doc, template, style, new Map(), dir);
    expect(tex).toMatch(/See \\ref\{sec:\d+\}/);
  });
});
