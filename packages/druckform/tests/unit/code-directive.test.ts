import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const ROOT = path.resolve(import.meta.dirname, "../fixtures/documents/code");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: {} } };
let template: ResolvedTemplate;
beforeAll(async () => {
  template = await resolveTemplate("base", loadAllTemplates(BUNDLED));
});

describe("::code", () => {
  it("typesets a file excerpt with its own line numbers", () => {
    const doc = {
      ...parseMarkdownString('::code{src="sub/app.py" lines="2-3" highlight="3"}\n'),
      rootFile: path.join(ROOT, "index.md"),
    };
    const tex = composeDocument(doc, template, style, new Map(), ROOT).tex;
    expect(tex).toContain("\\begin{Verbatim}[");
    expect(tex).toContain("firstnumber=2");
    expect(tex).toContain("numbers=left");
    expect(tex).toContain("highlightlines={3}");
    expect(tex).toContain("line2\nline3\n\\end{Verbatim}");
  });
});
