import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { mdToLatex } from "../../src/latex/md-to-latex.js";
import type { EmitOpts } from "../../src/latex/tokens-to-latex.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const ctx = {
  token: (n: string) => `\\${n}`,
  style: { colors: {}, fonts: {}, spacing: {} },
  frontmatter: {},
};
let opts: EmitOpts;
beforeAll(async () => {
  opts = {
    template: await resolveTemplate("base", loadAllTemplates(BUNDLED)),
    ctx,
    assetsRoot: "/a",
  } as EmitOpts;
});
const inline = (md: string) => mdToLatex(md, opts).trim();

describe("inline code with a language", () => {
  it("colours the span and consumes the group", () => {
    const tex = inline("Run `echo hi`{.sh} now");
    expect(tex).toContain("\\druckInlineCode{\\druckCode{");
    expect(tex).toContain("} now");
    expect(tex).not.toContain(".sh");
  });

  it("keeps what follows the group", () => {
    expect(inline("`x`{.sh}, more")).toMatch(/\}, more$/);
  });

  it("does not consume a group after a space", () => {
    expect(inline("`x` {.sh}")).toContain("\\{.sh\\}");
  });

  it("prints code without a language through the macro, and unknown languages plain", () => {
    expect(inline("`a_b`")).toBe("\\druckInlineCode{a\\_b}");
    expect(inline("`x`{.klingon}")).toBe("\\druckInlineCode{x}");
  });

  it("stays plain in headings, and still consumes the group", () => {
    const tex = inline("# Use `ls`{.sh}");
    expect(tex).toContain("\\texttt{ls}");
    expect(tex).not.toContain("druckCode");
    expect(tex).not.toContain(".sh");
  });
});
