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

const compose = (md: string) =>
  composeDocument(parseMarkdownString(md), template, style, new Map(), "/a").tex;

describe("landscape component", () => {
  it("landscape wraps children in the landscape environment with the hook", () => {
    const tex = compose(":::landscape\nWide text.\n:::");
    const begin = tex.indexOf("\\begin{landscape}\n\\druckLandscapeHook\n");
    const text = tex.indexOf("Wide text.");
    const end = tex.indexOf("\\end{landscape}");
    expect(begin).toBeGreaterThan(-1);
    expect(text).toBeGreaterThan(begin);
    expect(end).toBeGreaterThan(text);
  });

  it("engine core defines an empty landscape hook", () => {
    expect(ENGINE_CORE).toContain("\\newcommand{\\druckLandscapeHook}{}");
  });

  it("pdflscape is loaded", () => {
    expect(compose(":::landscape\nWide text.\n:::")).toContain("\\usepackage{pdflscape}");
  });
});
