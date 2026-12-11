import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type { ResolvedTemplate, StyleConfig, Visibility } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
const client: Visibility = { profile: "client", includeDrafts: false };
const internal: Visibility = { profile: "internal", includeDrafts: false };
let report: ResolvedTemplate;
let spy: ResolvedTemplate;

beforeAll(async () => {
  const all = loadAllTemplates(BUNDLED, FIXTURES);
  report = await resolveTemplate("report", all);
  spy = await resolveTemplate("profilectx", all);
});

function compose(md: string, template: ResolvedTemplate, v: Visibility = client): string {
  const doc = parseMarkdownString(md);
  const filtered = { ...doc, nodes: filterVisible(doc.nodes, v) };
  return composeDocument(filtered, template, style, new Map(), "/a", undefined, v).tex;
}

// The composer is also correct on an unfiltered tree (transparent blocks, inline hiding).
function composeUnfiltered(md: string, template: ResolvedTemplate, v: Visibility): string {
  return composeDocument(parseMarkdownString(md), template, style, new Map(), "/a", undefined, v)
    .tex;
}

describe("composer visibility", () => {
  it("omits :::internal content by default", () => {
    const tex = compose(":::internal\nSecret text\n:::\n\nPublic text", report);
    expect(tex).not.toContain("Secret text");
    expect(tex).toContain("Public text");
  });

  it("renders :::internal content transparently in the internal profile", () => {
    const tex = compose(":::internal\nSecret text\n:::", report, internal);
    expect(tex).toContain("Secret text");
  });

  it("hides a heading inside :::draft, and so its TOC entry, unless drafts are included", () => {
    const md = ":::draft\n# Draft heading\n:::\n";
    expect(compose(md, report)).not.toContain("Draft heading");
    expect(compose(md, report, { profile: "client", includeDrafts: true })).toContain(
      "Draft heading",
    );
  });

  it("hides a draft-flagged block, and treats draft=false as final", () => {
    expect(compose(':::callout{title="Wip" draft}\nx\n:::', report)).not.toContain("Wip");
    expect(compose(':::callout{title="Wip" draft=false}\nx\n:::', report)).toContain("Wip");
  });

  it("hides an audience=internal callout in client and renders it in internal", () => {
    const md = ':::callout{title="Budget" audience=internal}\nbody\n:::';
    expect(compose(md, report)).not.toContain("Budget");
    expect(compose(md, report, internal)).toContain("Budget");
  });

  it("never passes engine attributes to the component params", () => {
    const tex = compose(
      ":::paramspy{label=x audience=internal draft=false}\nhi\n:::",
      spy,
      internal,
    );
    expect(tex).toContain("KEYS=label\n");
  });

  it("hides and strips inline directives by attribute", () => {
    const md = "Text :badge[secret]{audience=internal} end";
    expect(compose(md, report)).not.toContain("secret");
    expect(composeUnfiltered(md, report, client)).not.toContain("secret");
    expect(compose(md, report, internal)).toContain("secret");
  });

  it("hides an inline directive inside a heading", () => {
    const md = "# Plan :badge[secret]{audience=internal}";
    const tex = compose(md, report);
    expect(tex).toContain("Plan");
    expect(tex).not.toContain("secret");
    expect(compose(md, report, internal)).toContain("secret");
  });

  it("hides an inline directive inside a table cell", () => {
    const md = "| A |\n|---|\n| x :badge[secret]{audience=internal} |\n";
    expect(compose(md, report)).not.toContain("secret");
  });
});

describe("composer heading labels", () => {
  it("labels headings in order and strips explicit ids", () => {
    const tex = compose("# Intro\n\n## Mengengerüst\n\n## Volumes {#volumes}", report);
    expect(tex).toContain("\\section{Intro}\\label{sec:1}");
    expect(tex).toContain("\\subsection{Mengengerüst}\\label{sec:2}");
    expect(tex).toContain("\\subsection{Volumes}\\label{sec:3}");
    expect(tex).not.toContain("{\\#volumes}");
  });

  it("does not spend a label on a hidden heading", () => {
    const tex = compose("# A\n\n:::internal\n# Hidden\n:::\n\n# B", report);
    expect(tex).not.toContain("Hidden");
    expect(tex).toContain("\\section{B}\\label{sec:2}");
  });
});
