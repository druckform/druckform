import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DocumentError } from "../../src/parse/document-error.js";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import type { ASTNode, ComponentBlock } from "../../src/sdk/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const MULTI = path.resolve(here, "../fixtures/documents/multi");
const fx = (name: string) => path.join(MULTI, name);

function lineOf(file: string, needle: string): number {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  return lines.findIndex((l) => l.includes(needle)) + 1;
}

function allText(nodes: ASTNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.type === "text") out.push(n.content);
    else out.push(...allText(n.block.children));
  }
  return out;
}

function includes(nodes: ASTNode[]): ComponentBlock[] {
  return nodes.flatMap((n) =>
    n.type === "component" && n.block.name === "include" ? [n.block] : [],
  );
}

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error("expected an error");
}

describe("::include", () => {
  it("assembles a document from several files", () => {
    const doc = parseDocument(fx("index.md"));
    expect(doc.frontmatter).toEqual({ title: "Multi" });
    const blocks = includes(doc.nodes);
    expect(doc.nodes).toHaveLength(3);
    expect(blocks).toHaveLength(3);
    for (const b of blocks) {
      expect(b.form).toBe("leaf");
      expect(b.sourceFile).toBe(fx("index.md"));
    }
    expect(blocks[1]?.params).toEqual({ shift: "1" });
    expect(blocks[1]?.sourceLine).toBe(lineOf(fx("index.md"), "::include[02-body.md]"));

    const [intro, body, appendix] = blocks.map((b) => allText(b.children).join("\n"));
    expect(intro).toContain("# Intro");
    expect(body).toContain("## Body");
    expect(body).toContain("### Nested");
    expect(appendix).toContain("# Appendix");
    expect(appendix).toContain("![](img/x.png)");

    expect(doc.files).toEqual(
      ["index.md", "01-intro.md", "02-body.md", "02b-nested.md", "appendix/a.md"].map(fx),
    );
  });

  it("records each included node's own file and line", () => {
    const doc = parseDocument(fx("index.md"));
    const [intro, body] = includes(doc.nodes);
    const introText = intro?.children[0];
    expect(introText).toMatchObject({ type: "text", sourceFile: fx("01-intro.md"), sourceLine: 1 });

    const bodyText = body?.children[0];
    expect(bodyText).toMatchObject({
      type: "text",
      sourceFile: fx("02-body.md"),
      sourceLine: lineOf(fx("02-body.md"), "# Body"),
    });
    const nested = body?.children.find(
      (n): n is { type: "component"; block: ComponentBlock } => n.type === "component",
    );
    expect(nested?.block).toMatchObject({
      name: "include",
      sourceFile: fx("02-body.md"),
      sourceLine: lineOf(fx("02-body.md"), "::include[02b-nested.md]"),
    });
    expect(nested?.block.children[0]).toMatchObject({
      sourceFile: fx("02b-nested.md"),
      sourceLine: 1,
    });
  });

  it("strips frontmatter of included files with a warning", () => {
    const doc = parseDocument(fx("index.md"));
    expect(doc.findings).toHaveLength(1);
    expect(doc.findings[0]).toMatchObject({
      severity: "warning",
      component: "include",
      file: "index.md",
      line: lineOf(fx("index.md"), "::include[02-body.md]"),
    });
    expect(doc.findings[0]?.message).toMatch(/frontmatter of 02-body\.md ignored/);
    expect(allText(doc.nodes).join("\n")).not.toContain("title: ignored");
  });

  it("fails on a missing file", () => {
    const err = catchError(() => parseDocument(fx("missing.md")));
    expect(err).toBeInstanceOf(DocumentError);
    expect((err as DocumentError).message).toMatch(
      /include: nope\.md not found \(from missing\.md:\d+\)/,
    );
    expect((err as DocumentError).file).toBe("missing.md");
    expect((err as DocumentError).line).toBe(3);
  });

  it("fails on a cycle", () => {
    expect(() => parseDocument(fx("cycle-a.md"))).toThrow(
      /include cycle: cycle-a\.md → cycle-b\.md → cycle-a\.md/,
    );
  });

  function chain(count: number): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "druck-include-"));
    for (let k = 0; k < count; k++) {
      const next = k + 1 < count ? `::include[d${k + 1}.md]\n` : "";
      fs.writeFileSync(path.join(dir, `d${k}.md`), `# D${k}\n\n${next}`);
    }
    return path.join(dir, "d0.md");
  }

  it("fails when includes nest deeper than 10", () => {
    expect(() => parseDocument(chain(12))).toThrow(
      /include depth exceeds 10 \(d0\.md → d1\.md → .* → d11\.md\)/,
    );
  });

  it("allows includes nested 10 deep", () => {
    expect(parseDocument(chain(11)).files).toHaveLength(11);
  });

  it("warns when a file is included twice, keeping both copies", () => {
    const doc = parseDocument(fx("twice.md"));
    expect(doc.findings).toHaveLength(1);
    expect(doc.findings[0]).toMatchObject({ severity: "warning", component: "include" });
    expect(doc.findings[0]?.message).toMatch(/01-intro\.md is included more than once/);
    expect(doc.findings[0]?.message).toContain("first at twice.md:1");
    expect(doc.findings[0]?.message).toContain("again at twice.md:3");
    expect(doc.files).toEqual([fx("twice.md"), fx("01-intro.md")]);
    const blocks = includes(doc.nodes);
    expect(blocks).toHaveLength(2);
    for (const b of blocks) expect(allText(b.children).join("\n")).toContain("# Intro");
  });

  it("warns that setext headings are not shifted", () => {
    const doc = parseDocument(fx("setext.md"));
    expect(doc.findings).toHaveLength(1);
    expect(doc.findings[0]).toMatchObject({
      severity: "warning",
      component: "include",
      file: "setext-child.md",
    });
    expect(doc.findings[0]?.message).toMatch(/setext heading .* not shifted/);
  });

  it("ignores ::include inside fenced code", () => {
    const doc = parseDocument(fx("fenced.md"));
    expect(includes(doc.nodes)).toHaveLength(0);
    expect(doc.files).toEqual([fx("fenced.md")]);
    expect(allText(doc.nodes).join("\n")).toContain("```\n::include[01-intro.md]\n```");
  });

  it("requires a document file", () => {
    expect(() => parseMarkdownString("::include[x.md]")).toThrow(
      /include requires a document file/,
    );
  });
});

describe("Obsidian embeds", () => {
  const strip = (nodes: ASTNode[]): unknown =>
    JSON.parse(
      JSON.stringify(nodes, (k, v) => (k === "sourceLine" || k === "sourceFile" ? undefined : v)),
    );

  function reference(): unknown {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "druck-embed-"));
    try {
      fs.copyFileSync(fx("01-intro.md"), path.join(dir, "01-intro.md"));
      const ref = path.join(dir, "ref.md");
      fs.writeFileSync(ref, "Before.\n\n::include[01-intro.md]\n\nAfter.\n");
      return strip(parseDocument(ref).nodes);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  it.each(["obsidian-wiki.md", "obsidian-md.md", "obsidian-img.md"])(
    "%s behaves like ::include",
    (name) => {
      const nodes = parseDocument(fx(name)).nodes;
      expect(includes(nodes)).toHaveLength(1);
      expect(strip(nodes)).toEqual(reference());
    },
  );

  it("leaves inline and non-Markdown embeds as text", () => {
    const doc = parseDocument(fx("obsidian-inline.md"));
    expect(includes(doc.nodes)).toHaveLength(0);
    const text = allText(doc.nodes).join("\n");
    expect(text).toContain("See ![[01-intro]] here.");
    expect(text).toContain("![](pic.png)");
  });

  it("leaves embeds inside fenced code as text", () => {
    const doc = parseDocument(fx("obsidian-fenced.md"));
    expect(includes(doc.nodes)).toHaveLength(0);
    expect(allText(doc.nodes).join("\n")).toContain("![[01-intro]]");
  });

  describe("fence openers with a backtick in the info string", () => {
    it("does not treat ```js``` as a fence: later comments are stripped", () => {
      const doc = parseDocument(fx("inlinefence-comment.md"));
      const text = allText(doc.nodes).join("\n");
      expect(text).not.toContain("<!--");
      expect(text).toContain("after");
    });

    it("does not treat ```js``` as a fence: later includes are expanded", () => {
      const doc = parseDocument(fx("inlinefence-include.md"));
      expect(includes(doc.nodes)).toHaveLength(1);
    });
  });

  describe("unterminated comments", () => {
    it("keeps the text and warns with file and line", () => {
      const doc = parseDocument(fx("unterminated.md"));
      expect(allText(doc.nodes).join("\n")).toContain("secret");
      expect(doc.findings).toEqual([
        expect.objectContaining({
          severity: "warning",
          component: "document",
          message: "unterminated HTML comment",
          file: "unterminated.md",
          line: 3,
        }),
      ]);
    });

    it("warns for included files with their own file and line", () => {
      const doc = parseDocument(fx("unterminated-include.md"));
      expect(doc.findings).toEqual([
        expect.objectContaining({
          message: "unterminated HTML comment",
          file: "sub/unterminated-child.md",
          line: 3,
        }),
      ]);
    });
  });
});
