import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const DOCS = path.resolve(import.meta.dirname, "../fixtures/documents");
const MULTI = path.join(DOCS, "multi");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
let template: ResolvedTemplate;

beforeAll(async () => {
  template = await resolveTemplate("base", loadAllTemplates(BUNDLED));
});

describe("composer with includes", () => {
  it("renders included files in place, shifted, in order", async () => {
    const doc = await parseDocument(path.join(MULTI, "index.md"));
    const { tex, sourceMap } = composeDocument(doc, template, style, new Map(), MULTI);
    const at = (s: string) => tex.indexOf(s);
    const order = [
      "\\section{Intro}",
      "\\subsection{Body}",
      "\\subsubsection{Nested}",
      "\\section{Appendix}",
    ].map(at);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(tex).toMatch(/\\includegraphics[^\n]*appendix\/img\/x\.png/);
    const files = [...sourceMap.values()].map((e) => e.sourceFile ?? "");
    expect(files.some((f) => f.endsWith("02b-nested.md"))).toBe(true);
  });

  it("resolves a root-file image against the assets root", () => {
    const doc = parseMarkdownString("![](pic.png)");
    const { tex } = composeDocument(doc, template, style, new Map(), "/assets");
    expect(tex).toContain("/assets/pic.png");
  });

  it("leaves single-file output unchanged", async () => {
    const doc = await parseDocument(path.join(DOCS, "valid.md"));
    const { tex } = composeDocument(doc, template, style, new Map(), DOCS);
    // The component-preamble order varies between runs (pre-existing), so the
    // snapshot covers the body, which is what includes could change.
    expect(tex.slice(tex.indexOf("\\begin{document}"))).toMatchSnapshot();
  });
});
