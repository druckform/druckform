import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ENGINE_CORE, composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
let template: ResolvedTemplate;

beforeAll(async () => {
  template = await resolveTemplate("base", loadAllTemplates(BUNDLED));
});

describe("composer document shell", () => {
  it("assembles documentclass + engine core + shell in order", () => {
    const { tex } = composeDocument(
      parseMarkdownString("# Title\n\nBody."),
      template,
      style,
      new Map(),
      "/a",
    );
    expect(tex.startsWith("\\documentclass{article}")).toBe(true);
    for (const pkg of [
      "\\usepackage{fontspec}",
      "\\usepackage{xcolor}",
      "\\usepackage{graphicx}",
      "\\usepackage{hyperref}",
      "\\usepackage[normalem]{ulem}",
    ]) {
      expect(tex).toContain(pkg);
    }
    expect(tex).toContain("\\definecolor{druckAccent}{HTML}{111111}"); // style preamble
    expect(tex).toContain("\\begin{document}");
    expect(tex).toContain("\\end{document}");
    expect(tex).not.toContain("DRUCKFORM_BODY"); // marker substituted
  });

  it("keeps the head unchanged without lang or figure-numbering", () => {
    const { tex } = composeDocument(parseMarkdownString("Body."), template, style, new Map(), "/a");
    expect(tex.startsWith(`\\documentclass{article}\n${ENGINE_CORE}\n`)).toBe(true);
    expect(tex).not.toContain("babel");
    expect(tex).not.toContain("counterwithin");
  });

  it("emits babel and counterwithin for lang and figure-numbering", () => {
    const doc = parseMarkdownString("---\nlang: de\nfigure-numbering: section\n---\nBody.");
    const { tex } = composeDocument(doc, template, style, new Map(), "/a");
    const babel = tex.indexOf("\\usepackage[shorthands=off,ngerman]{babel}");
    const within = tex.indexOf("\\counterwithin{figure}{section}\n\\counterwithin{table}{section}");
    expect(babel).toBeGreaterThan(tex.indexOf("\\usepackage{fontspec}"));
    expect(babel).toBeLessThan(tex.indexOf("\\usepackage{hyperref}"));
    expect(within).toBeGreaterThan(tex.indexOf("\\newcommand{\\druckPageRefText}"));
    expect(within).toBeLessThan(tex.indexOf("\\begin{document}"));
  });

  it("rejects :::document used as a body block", () => {
    const doc = parseMarkdownString(":::document{}\nx\n:::\n");
    expect(() => composeDocument(doc, template, style, new Map(), "/a")).toThrow(
      /renderer-internal/,
    );
  });

  it("keeps the source map aligned: the body's heading maps to its .md line", () => {
    // Line 1 of the doc is the heading.
    const { tex, sourceMap } = composeDocument(
      parseMarkdownString("# Heading"),
      template,
      style,
      new Map(),
      "/a",
    );
    const texLines = tex.split("\n");
    const headingTexLine = texLines.findIndex((l) => l.includes("\\section{Heading}")) + 1; // 1-based
    expect(headingTexLine).toBeGreaterThan(0);
    expect(sourceMap.get(headingTexLine)?.sourceLine).toBe(1);
  });
});

describe("composer: alias follows an overridden callout", () => {
  it("renders :::warning with the child's callout and the warn variant", async () => {
    const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");
    const tpl = await resolveTemplate("aliasfollow", loadAllTemplates(BUNDLED, FIXTURES));
    const { tex } = composeDocument(
      parseMarkdownString(':::warning{title="T"}\nBody\n:::'),
      tpl,
      style,
      new Map(),
      "/a",
    );
    expect(tex).toContain("\\childCallout{warn}{T}");
  });
});

describe("composer: ctx.color", () => {
  it("gives components the bare colour name of a style token", async () => {
    const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");
    const tpl = await resolveTemplate("colorref", loadAllTemplates(BUNDLED, FIXTURES));
    const { tex } = composeDocument(parseMarkdownString("::swatch"), tpl, style, new Map(), "/a");
    expect(tex).toContain("\\colorbox{druckAccent}{x}");
  });
});

describe("composer: ctx.profile and ctx.includeDrafts", () => {
  it("exposes the visibility on every component ctx", async () => {
    const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");
    const tpl = await resolveTemplate("profilectx", loadAllTemplates(BUNDLED, FIXTURES));
    const doc = parseMarkdownString("::probe");
    const internal = composeDocument(doc, tpl, style, new Map(), "/a", "/tmp", {
      profile: "internal",
      includeDrafts: true,
    });
    expect(internal.tex).toContain("PROFILE=internal DRAFTS=true");
    const dflt = composeDocument(doc, tpl, style, new Map(), "/a");
    expect(dflt.tex).toContain("PROFILE=client DRAFTS=false");
  });
});

describe("list components in a composed document", () => {
  it("renders ::list-of-figures and ::list-of-tables in the body", () => {
    const doc = parseMarkdownString("::list-of-figures\n\n::list-of-tables\n");
    const { tex } = composeDocument(doc, template, style, new Map(), "/a");
    const body = tex.slice(tex.indexOf("\\begin{document}"));
    expect(body).toContain("\\listoffigures");
    expect(body).toContain("\\listoftables");
  });
});
