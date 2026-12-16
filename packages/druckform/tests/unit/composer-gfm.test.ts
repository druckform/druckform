import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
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

describe("composer GFM integration", () => {
  it("emits a table and pulls in tabularx/booktabs/hyperref/ulem packages", () => {
    const doc = parseMarkdownString("| A | B |\n|--|--|\n| 1 | 2 |\n\nSee [link](https://x.com).");
    const { tex } = composeDocument(doc, template, style, new Map(), "/assets");
    expect(tex).toContain("\\begin{tabularx}");
    expect(tex).toContain("\\usepackage{tabularx}");
    expect(tex).toContain("\\usepackage{booktabs}");
    expect(tex).toContain("\\usepackage{hyperref}");
    expect(tex).toContain("\\usepackage[normalem]{ulem}");
    expect(tex).toContain("\\href{https://x.com}{link}");
  });
});

describe("figures and links", () => {
  const compose = (md: string) =>
    composeDocument(parseMarkdownString(md), template, style, new Map(), "/assets").tex;

  it("keeps floats within their section: a barrier before every level-1 heading", () => {
    const tex = compose("# One\n\nText.\n\n## Sub\n\nMore.\n\n# Two\n");
    expect(tex.match(/\\druckSectionBarrier\n\\section/g)).toHaveLength(2);
    expect(tex).not.toMatch(/\\druckSectionBarrier\n\\subsection/);
  });

  it("defines the barrier in the engine core so it is a no-op inside boxes", () => {
    const tex = compose("Body.");
    expect(tex).toContain("\\usepackage{placeins}");
    expect(tex).toContain("\\newcommand{\\druckSectionBarrier}{\\ifinner\\else\\FloatBarrier\\fi}");
  });

  it("draws no boxes around links", () => {
    const tex = compose("See [link](https://x.com).");
    expect(tex).toContain("\\usepackage{hyperref}\n\\hypersetup{hidelinks}");
  });
});
