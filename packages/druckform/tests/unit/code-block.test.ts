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
const compose = (md: string) =>
  composeDocument(parseMarkdownString(md), template, style, new Map(), "/assets").tex;

describe("fenced code blocks", () => {
  it("typesets highlighted code with fvextra", () => {
    const tex = compose('```python {highlight="2" numbers}\nimport os\nx = 1\n```\n');
    expect(tex).toContain("\\begin{Verbatim}[");
    expect(tex).toContain("commandchars=\\\\\\{\\}");
    expect(tex).toContain("highlightlines={2}");
    expect(tex).toContain("numbers=left");
    expect(tex).toContain("\\druckCode{Keyword}{import}");
    expect(tex).toContain("\\usepackage{fvextra}");
    expect(tex).not.toContain("lstlisting");
  });

  it("prints a block without language plain, without numbers", () => {
    const plain = compose("```\na {b}\n```\n");
    expect(plain).toContain("a \\druckCodeLB{}b\\druckCodeRB{}");
    expect(plain).not.toContain("numbers=left");
  });

  it("starts numbering at start", () => {
    expect(compose("```python {start=10 highlight=12}\na\nb\nc\n```\n")).toContain(
      "firstnumber=10",
    );
  });

  it("falls back to built-in colours unless the style defines them", () => {
    const tex = compose("```python\nx\n```\n");
    expect(tex).toContain("\\providecolor{druckCodeKeyword}{HTML}{");
    expect(tex).toContain("\\@ifundefinedcolor{druckCodeHighlight}");
  });

  it("prints the numbers of marked lines in bold", () => {
    const tex = compose('```python {highlight="2,3"}\na\nb\nc\n```\n');
    // fancyvrb rejects braces on the \\begin/\\end lines: the group gets its own lines.
    expect(tex).toContain("\\begingroup\\def\\druckCodeMarked{,2,3,}\n\\begin{Verbatim}[");
    expect(tex).toContain("\\end{Verbatim}\n\\endgroup");
    expect(tex).toContain("\\renewcommand{\\theFancyVerbLine}");
  });
});
