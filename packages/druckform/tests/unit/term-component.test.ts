import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildGlossaryView } from "../../src/latex/glossary-view.js";
import { glossaryKey } from "../../src/parse/glossary-usage.js";
import type { GlossaryView } from "../../src/sdk/types.js";
import { renderComponent } from "../helpers/render-component.js";

const TERM = path.resolve(import.meta.dirname, "../../templates/base/components/term.ts");

function view(hasGlossary = true, plainOnly = false): GlossaryView {
  return buildGlossaryView({
    definitions: new Map([["API", { definition: "Interface.", file: "g.yaml" }]]),
    uses: [{ key: "API", plain: plainOnly, line: 1 }],
    hasGlossary,
    keyOf: glossaryKey,
  });
}

function term(glossary: GlossaryView, content: string, extra: Record<string, unknown> = {}) {
  return renderComponent(TERM, extra, {
    children: content,
    ctx: { glossary, directiveContent: content },
  });
}

describe("term component", () => {
  it("anchors and links the first use", async () => {
    expect(await term(view(), "API")).toBe(
      "\\hyperlink{druckgls:0}{\\phantomsection\\label{druckglsuse:0}\\druckTermFirst{API}}",
    );
  });

  it("links later uses without the first-use mark", async () => {
    const g = view();
    await term(g, "API");
    expect(await term(g, "API")).toBe("\\hyperlink{druckgls:0}{\\druckTerm{API}}");
  });

  it("does not link without a glossary", async () => {
    expect(await term(view(false), "API")).toBe(
      "\\phantomsection\\label{druckglsuse:0}\\druckTermFirst{API}",
    );
  });

  it("renders a plain-context use as its text and keeps the first use", async () => {
    const g = view();
    const out = await renderComponent(
      TERM,
      {},
      { children: "API", ctx: { glossary: g, directiveContent: "API", plainContext: true } },
    );
    expect(out).toBe("API");
    expect(await term(g, "API")).toContain("\\druckTermFirst{API}");
  });

  it("leaves an undefined term unchanged", async () => {
    expect(await term(view(), "SLA")).toBe("SLA");
  });

  it("resolves key=", async () => {
    expect(await term(view(), "interfaces", { key: "API" })).toBe(
      "\\hyperlink{druckgls:0}{\\phantomsection\\label{druckglsuse:0}\\druckTermFirst{interfaces}}",
    );
  });
});

describe("term in composeDocument", () => {
  it("shares one glossary view across the render", async () => {
    const { composeDocument } = await import("../../src/latex/composer.js");
    const { parseMarkdownString } = await import("../../src/parse/parser.js");
    const { loadAllTemplates } = await import("../../src/template/loader.js");
    const { resolveTemplate } = await import("../../src/template/resolver.js");
    const bundled = path.resolve(import.meta.dirname, "../../templates");
    const template = await resolveTemplate("base", loadAllTemplates(bundled));
    const doc = parseMarkdownString(
      "---\nglossary: a.yaml\n---\n# The :term[API]\n\nUse :term[API].\n\nAgain :term[API].\n",
    );
    doc.rootFile = path.resolve(import.meta.dirname, "../fixtures/glossary/doc.md");
    const style = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
    const { tex } = composeDocument(doc, template, style, new Map(), "/assets");
    expect(tex).toContain("The API}");
    expect(tex).toContain("Use \\phantomsection\\label{druckglsuse:0}\\druckTermFirst{API}.");
    expect(tex).toContain("Again \\druckTerm{API}.");
    expect(tex).toContain("\\providecommand{\\druckTermFirst}");
  });
});
