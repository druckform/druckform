import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildGlossaryView } from "../../src/latex/glossary-view.js";
import { mdToLatex } from "../../src/latex/md-to-latex.js";
import { type EmitOpts, classifyLink } from "../../src/latex/tokens-to-latex.js";
import { glossaryKey } from "../../src/parse/glossary-usage.js";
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
  const all = loadAllTemplates(BUNDLED);
  const template = await resolveTemplate("base", all);
  opts = { template, ctx, assetsRoot: "/assets" };
});

describe("mdToLatex (GFM)", () => {
  it("escapes plain inline text and bold/italic/code", () => {
    expect(mdToLatex("a **b** *c* `d&e`", opts)).toContain(
      "a \\textbf{b} \\textit{c} \\texttt{d\\&e}",
    );
  });

  it("renders a heading via block:heading", () => {
    expect(mdToLatex("# Title", opts)).toContain("\\section{Title}");
  });

  it("renders an unordered list via block:list", () => {
    expect(mdToLatex("- one\n- two", opts)).toContain(
      "\\begin{itemize}\n\\item one\n\\item two\n\\end{itemize}",
    );
  });

  it("renders an ordered list", () => {
    expect(mdToLatex("1. one\n2. two", opts)).toContain("\\begin{enumerate}");
  });

  it("renders a task list with checkboxes", () => {
    expect(mdToLatex("- [x] done\n- [ ] todo", opts)).toContain(
      "\\item[$\\boxtimes$] done\n\\item[$\\square$] todo",
    );
  });

  it("renders a GFM table with alignment", () => {
    const out = mdToLatex("| A | B |\n|:--|--:|\n| 1 | 2 |", opts);
    expect(out).toContain(
      "\\begin{tabularx}{\\linewidth}{>{\\raggedright\\arraybackslash}X>{\\raggedleft\\arraybackslash}X}",
    );
    expect(out).toContain("\\textbf{A} & \\textbf{B} \\\\");
    expect(out).toContain("1 & 2 \\\\");
  });

  it("renders a blockquote", () => {
    expect(mdToLatex("> quoted", opts)).toContain("\\begin{quote}");
  });

  it("renders a fenced code block verbatim (no escaping of body)", () => {
    expect(mdToLatex("```\na & b\n```", opts)).toContain(
      "\\begin{lstlisting}\na & b\n\\end{lstlisting}",
    );
  });

  it("renders a link with hyperref", () => {
    expect(mdToLatex("[text](https://x.com)", opts)).toContain("\\href{https://x.com}{text}");
  });

  it("renders strikethrough", () => {
    expect(mdToLatex("~~gone~~", opts)).toContain("\\sout{gone}");
  });

  it("renders a horizontal rule", () => {
    expect(mdToLatex("---", opts)).toContain("\\noindent\\rule{\\linewidth}{0.4pt}");
  });

  it("resolves image paths against the assets root", () => {
    expect(mdToLatex("![alt](pic.png)", opts)).toContain(
      "\\includegraphics[max width=\\linewidth, max totalheight=\\druckImageMaxHeight]{/assets/pic.png}",
    );
  });
});

describe("mdToLatex heading ids", () => {
  it("strips an explicit id and adds no label without headingLabels", () => {
    const out = mdToLatex("## Use `x` {#use}", opts);
    expect(out).toContain("\\subsection{Use \\texttt{x}}");
    expect(out).not.toContain("\\label");
  });

  it("consumes headingLabels in order", () => {
    const out = mdToLatex("# A\n\n# B", { ...opts, headingLabels: ["sec:7", "sec:8"] });
    expect(out).toContain("\\section{A}\\label{sec:7}");
    expect(out).toContain("\\section{B}\\label{sec:8}");
  });
});

describe("classifyLink", () => {
  it("separates internal Markdown/anchor links from external ones", () => {
    expect(classifyLink("#a")).toBe("internal");
    expect(classifyLink("b.md")).toBe("internal");
    expect(classifyLink("../B.MD#x")).toBe("internal");
    expect(classifyLink("https://x.y/a.md")).toBe("external");
    expect(classifyLink("mailto:a@b.c")).toBe("external");
    expect(classifyLink("file.pdf")).toBe("external");
  });

  it("emits plain text for an internal link without a resolver", () => {
    expect(mdToLatex("[t](b.md)", opts)).toContain("t");
    expect(mdToLatex("[t](b.md)", opts)).not.toContain("\\href");
  });
});

describe("table attribute line", () => {
  const withRecorder = (seen: unknown[]): EmitOpts => {
    const orig = opts.template.components["block:table"];
    if (!orig) throw new Error("no block:table");
    return {
      ...opts,
      template: {
        ...opts.template,
        components: {
          ...opts.template.components,
          "block:table": {
            ...orig,
            def: {
              ...orig.def,
              render: (_p: unknown, _c: unknown, _x: unknown, el: unknown) => {
                seen.push((el as { attrs: unknown }).attrs);
                return "TABLE";
              },
            },
          },
        },
      },
    } as EmitOpts;
  };
  const T = "| a | b |\n|---|---|\n| 1 | 2 |";

  it("consumes the attribute line and renders the caption as inline LaTeX", () => {
    const seen: unknown[] = [];
    const out = mdToLatex(`${T}\n\n{caption="*C*" #t}`, withRecorder(seen));
    expect(seen).toEqual([{ caption: "\\textit{C}", id: "t", classes: [] }]);
    expect(out).toBe("TABLE");
  });
  it("gives a plain table empty attrs", () => {
    const seen: unknown[] = [];
    mdToLatex(T, withRecorder(seen));
    expect(seen).toEqual([{ classes: [] }]);
  });
  it("consumes only the first attribute paragraph", () => {
    const seen: unknown[] = [];
    const out = mdToLatex(`${T}\n\n{caption="A"}\n\n{x}`, withRecorder(seen));
    expect(out).toBe("TABLE\n\n\\{x\\}");
    expect(seen).toEqual([{ caption: "A", classes: [] }]);
  });
  it("leaves {x} not after a table as text", () => {
    expect(mdToLatex("para\n\n{x}", opts)).toContain("\\{x\\}");
  });
  it("is consumed inside a container body", async () => {
    const { parseMarkdownString } = await import("../../src/parse/parser.js");
    const doc = parseMarkdownString(`:::callout\n${T}\n\n{caption="C"}\n:::\n`);
    const body =
      (doc.nodes[0] as { block: { children: Array<{ content: string }> } }).block.children[0]
        ?.content ?? "";
    const seen: unknown[] = [];
    expect(mdToLatex(body, withRecorder(seen))).toBe("TABLE");
    expect(seen).toEqual([{ caption: "C", classes: [] }]);
  });
});

describe("term plain contexts", () => {
  function withTerms(...keys: string[]): EmitOpts {
    const glossary = buildGlossaryView({
      definitions: new Map(keys.map((k) => [k, { definition: "d", file: "g.yaml" }])),
      uses: keys.map((key) => ({ key, plain: false, line: 1 })),
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    return { ...opts, ctx: { ...opts.ctx, glossary } };
  }

  it("renders a heading term as plain text", () => {
    const out = mdToLatex("# The :term[API]", withTerms("API"));
    expect(out).toContain("\\section{The API}");
    expect(out).not.toContain("\\druckTerm");
  });

  it("renders a term inside link text without a hyperlink", () => {
    const out = mdToLatex("[see :term[API]](https://x.y)", withTerms("API"));
    expect(out).toContain("\\href{https://x.y}{see API}");
    expect(out).not.toContain("\\hyperlink");
  });

  it("renders a term nested in a directive inside link text plainly", () => {
    const out = mdToLatex("[see :badge[:term[API]]](https://x.y)", withTerms("API"));
    expect(out).not.toContain("\\hyperlink");
  });

  it("renders a table header term plainly and a body-cell term as a term", () => {
    const out = mdToLatex("| :term[API] |\n|--|\n| :term[API] |", withTerms("API"));
    expect(out).toContain("\\textbf{API}");
    expect(out).toContain("\\druckTermFirst{API}");
    // block:table emits the body in both of its \if branches; only one is typeset.
    expect(out).not.toContain("\\textbf{\\hyperlink");
  });

  it("renders a caption term plainly", () => {
    const out = mdToLatex('| A |\n|--|\n| 1 |\n\n{caption=":term[API] list"}', withTerms("API"));
    expect(out).not.toContain("\\druckTerm");
    expect(out).toContain("API list");
  });

  it("renders a term inside :todo as plain text (the .tdo entry cannot hold labels or links)", () => {
    const out = mdToLatex("Fix :todo[check the :term[API] here] now.", withTerms("API"));
    expect(out).toContain("check the API here");
    expect(out).not.toContain("\\druckTerm");
    expect(out).not.toContain("\\label");
    expect(out).not.toContain("\\hyperlink");
  });

  it("escapes term text inside the macro", () => {
    const out = mdToLatex("Use :term[C++] and :term[R&D].", withTerms("C++", "R&D"));
    expect(out).toContain("\\druckTermFirst{C++}");
    expect(out).toContain("\\druckTermFirst{R\\&D}");
  });
});
