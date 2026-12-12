import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { pdfMetadata } from "../../src/latex/document-settings.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { escapeTeX } from "../../src/sdk/tex.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
let template: ResolvedTemplate;

beforeAll(async () => {
  template = await resolveTemplate("base", loadAllTemplates(BUNDLED));
});

describe("pdfMetadata", () => {
  it("collapses blank lines and whitespace in values", () => {
    expect(pdfMetadata({ subtitle: "a\n\nb" })).toContain("pdfsubject={a b}");
    expect(pdfMetadata({ subtitle: " \n\n " })).toBe("");
  });

  it("maps every key", () => {
    const out = pdfMetadata({
      title: "T",
      author: "A",
      subtitle: "S",
      keywords: "a, b",
      lang: "de",
    });
    expect(out.startsWith("\\hypersetup{")).toBe(true);
    for (const part of [
      "pdftitle={T}",
      "pdfauthor={A}",
      "pdfsubject={S}",
      "pdfkeywords={a, b}",
      "pdflang={de}",
    ])
      expect(out).toContain(part);
  });

  it("emits nothing without keys", () => {
    expect(pdfMetadata({ toc: "false" })).toBe("");
  });

  it("omits an invalid lang", () => {
    const out = pdfMetadata({ title: "T", lang: "xx" });
    expect(out).toContain("pdftitle={T}");
    expect(out).not.toContain("pdflang");
  });

  it("escapes TeX specials", () => {
    const title = "R&D 100% #1 a_b";
    expect(pdfMetadata({ title })).toContain(`pdftitle={${escapeTeX(title)}}`);
  });

  it("composer head carries the metadata after the engine core", () => {
    const { tex } = composeDocument(
      parseMarkdownString("---\ntitle: T\n---\n\nBody."),
      template,
      style,
      new Map(),
      "/a",
    );
    const hyper = tex.indexOf("\\usepackage{hyperref}");
    const set = tex.indexOf("\\hypersetup{pdftitle={T}}");
    expect(hyper).toBeGreaterThan(-1);
    expect(set).toBeGreaterThan(hyper);
    expect(tex.indexOf("\\begin{document}")).toBeGreaterThan(set);
  });
});
