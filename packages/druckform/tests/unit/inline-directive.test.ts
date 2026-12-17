import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { mdToLatex } from "../../src/latex/md-to-latex.js";
import type { ResolvedTemplate } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { testCtx } from "../helpers/render-component.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");
let template: ResolvedTemplate;

beforeAll(async () => {
  // "inlinetheme" ships a `badge` inline component: emits \fbox{<children>}
  template = await resolveTemplate("inlinetheme", loadAllTemplates(BUNDLED, FIXTURES));
});

function render(src: string): string {
  return mdToLatex(src, { template, ctx: testCtx(), assetsRoot: "/a" });
}

describe("inline directives", () => {
  it("renders a registered inline component with its bracket content", () => {
    expect(render("Status: :badge[NEW] today")).toContain("Status: \\fbox{NEW} today");
  });
  it("passes attributes as params and renders inline markdown in content", () => {
    // badge emits \fbox{<children>}; content **bold** must become \textbf
    expect(render(":badge[**hi**]{tone=warn}")).toContain("\\fbox{\\textbf{hi}}");
  });
  it("does not count an escaped \\[ as an opening bracket", () => {
    expect(render(":badge[a\\[b] and c]")).toContain("\\fbox{a[b} and c]");
  });
  it("does not treat an escaped \\] as the closing bracket", () => {
    expect(render(":badge[a\\]b] tail")).toContain("\\fbox{a]b} tail");
  });
  it("does NOT fire on prose colons (colon not followed by a letter+bracket)", () => {
    expect(render("at 10:30 and localhost:8080")).toContain("10:30");
    expect(render("at 10:30 and localhost:8080")).toContain("localhost:8080");
  });
  it("does NOT fire without a following bracket/brace", () => {
    expect(render("a :badge b")).toContain(":badge");
  });
  it("throws on a structurally-fired but unregistered inline name", () => {
    expect(() => render(":nope[x]")).toThrow(/nope/);
  });
  it("applies a registration's defaults on the inline render path (M6)", () => {
    // "urgent" is an inline alias of "loud" with default { tone: urgent }.
    // Without merging that default in, the underlying component's own zod
    // default ("normal") would win instead.
    expect(render(":urgent[NEW]")).toContain("\\fbox{[urgent] NEW}");
  });
  it("still lets an explicit param override the alias's default", () => {
    expect(render(":urgent[NEW]{tone=critical}")).toContain("\\fbox{[critical] NEW}");
  });
});

describe("inline directive parsing", () => {
  it("keeps a nested directive's brackets inside the outer content", async () => {
    const { markdown } = await import("../../src/latex/md-to-latex.js");
    const [inline] = markdown.parseInline("a :outer[x :inner[y] z] b", {});
    const d = inline?.children?.find((t) => t.type === "directive_inline");
    expect((d?.meta as { content: string } | undefined)?.content).toBe("x :inner[y] z");
  });

  it("parses a directive inside link text", async () => {
    const { markdown } = await import("../../src/latex/md-to-latex.js");
    const html = markdown.render("[see :tag[API]](https://example.com)");
    expect(html).toContain("https://example.com");
  });
});
