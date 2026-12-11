import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type { ParsedDocument } from "../../src/sdk/types.js";
import type {
  ResolvedComponentEntry,
  ResolvedTemplate,
  StyleConfig,
  Visibility,
} from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const LINKS = path.resolve(import.meta.dirname, "../fixtures/documents/links");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
const v: Visibility = { profile: "client", includeDrafts: false };
let template: ResolvedTemplate;

beforeAll(async () => {
  template = await resolveTemplate("base", loadAllTemplates(BUNDLED));
  const refEntry = template.components.ref as ResolvedComponentEntry;
  template.components.x = {
    ...refEntry,
    defaults: {},
    def: {
      ...refEntry.def,
      meta: { ...refEntry.def.meta, name: "x" },
      render: (_p, _c, ctx) => `X<${ctx.directiveContent}>`,
    },
  };
});

function composeDoc(doc: ParsedDocument): string {
  const filtered = { ...doc, nodes: filterVisible(doc.nodes, v) };
  return composeDocument(filtered, template, style, new Map(), LINKS, undefined, v).tex;
}

/** Label of the heading whose title is `title` in the composed tex. */
function labelOf(tex: string, title: string): string {
  const m = new RegExp(`\\{${title}\\}\\\\label\\{(sec:\\d+)\\}`).exec(tex);
  if (!m?.[1]) throw new Error(`no label for ${title}`);
  return m[1];
}

let tex: string;
beforeAll(async () => {
  tex = composeDoc(await parseDocument(path.join(LINKS, "index.md")));
});

describe("composer links", () => {
  it("turns links to included files and anchors into \\hyperref", () => {
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Beta")}]{see B}`);
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Detail")}]{detail}`);
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Local")}]{here}`);
  });

  it("leaves unresolved links as plain text", () => {
    expect(tex).toContain("gone and bad");
    expect(tex).not.toMatch(/\\(href|hyperref)[^\n]*\{(gone|bad)\}/);
  });

  it("keeps external and non-Markdown links as \\href", () => {
    expect(tex).toContain("\\href{https://example.com}{web}");
    expect(tex).toContain("\\href{file.pdf}{pdf}");
  });

  it("resolves unicode anchors and percent-encoded file names", () => {
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Mengengerüst")}]{u}`);
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Spaced chapter")}]{s}`);
  });

  it("resolves paths relative to the including file's directory", () => {
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Intro")}]{back}`);
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Beta")}]{b}`);
  });

  it("escapes link text and keeps braces balanced, resolved or not", () => {
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Local")}]{50\\% \\& more}`);
    const line = tex.split("\n").find((l) => l.includes("broken 50")) ?? "";
    expect(line).toContain("broken 50\\% \\& more");
    expect(line.split("{").length).toBe(line.split("}").length);
  });

  it("resolves a link inside a component's child text", () => {
    expect(tex).toMatch(/See \\hyperref\[sec:\d+\]\{x\} here/);
  });

  it("appends a page reference when xref-page is true", async () => {
    const doc = await parseDocument(path.join(LINKS, "index.md"));
    const withPage = composeDoc({
      ...doc,
      frontmatter: { ...(doc.frontmatter ?? {}), "xref-page": "true" },
    });
    const l = labelOf(withPage, "Beta");
    expect(withPage).toContain(`\\hyperref[${l}]{see B} (\\druckPageRefText~\\pageref{${l}})`);
    expect(withPage).toContain("\\newcommand{\\druckPageRefText}{p.}");
  });

  it("resolves an anchor written as heading text", () => {
    expect(tex).toContain(`\\hyperref[${labelOf(tex, "Open Points")}]{op}`);
  });

  it("resolves an anchor in string input", () => {
    const t = composeDoc(parseMarkdownString("# Some heading\n\n[x](#some-heading)"));
    expect(t).toContain("\\hyperref[sec:1]{x}");
  });
});

describe("section references", () => {
  it("references a heading by number or title", () => {
    const vol = labelOf(tex, "Volumes");
    expect(tex).toContain(`\\ref{${vol}} and \\nameref{${vol}} and`);
  });

  it("resolves file and file#id targets", () => {
    expect(tex).toContain(
      `\\ref{${labelOf(tex, "Detail")}} and \\ref{${labelOf(tex, "Beta")}} and`,
    );
  });

  it("falls back to escaped text when unresolved", () => {
    expect(tex).toContain("and nowhere and a\\_b and");
  });

  it("keeps the default fig kind unchanged", () => {
    expect(tex).toContain("\\ref{fig:arch}");
  });

  it("exposes the raw directive content to components", () => {
    const t = composeDoc(parseMarkdownString("# H\n\nSee :x[b.md#detail]."));
    expect(t).toContain("X<b.md#detail>");
  });

  it("omits the page reference inside heading text but keeps it in paragraphs", () => {
    const doc = parseMarkdownString("# B\n\n## See [B](#b)\n\nPara [B](#b).");
    const t = composeDoc({ ...doc, frontmatter: { "xref-page": "true" } });
    const heading = t.split("\n").find((l) => l.includes("See \\hyperref")) ?? "";
    expect(heading).toMatch(/\\hyperref\[sec:1\]\{B\}/);
    expect(heading).not.toContain("pageref");
    expect(t).toMatch(/Para \\hyperref\[sec:1\]\{B\} \(\\druckPageRefText~\\pageref\{sec:1\}\)/);
  });
});
