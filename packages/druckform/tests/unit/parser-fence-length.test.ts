import path from "node:path";
import { describe, expect, it } from "vitest";
import { stripHtmlComments } from "../../src/parse/comments.js";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import { escalateUnclosedFences } from "../../src/parse/visibility.js";
import type { ASTNode, ComponentBlock } from "../../src/sdk/types.js";

const MULTI = path.resolve(import.meta.dirname, "../fixtures/documents/multi");

function block(node: ASTNode | undefined): ComponentBlock {
  if (node?.type !== "component") throw new Error("expected component");
  return node.block;
}

describe("container fence length", () => {
  it("nests a three-colon container inside a four-colon one", () => {
    const doc = parseMarkdownString("::::outer\n:::inner\nx\n:::\n::::\n\nafter\n");
    expect(doc.nodes).toHaveLength(2);
    const outer = block(doc.nodes[0]);
    expect(outer.name).toBe("outer");
    expect(block(outer.children[0]).name).toBe("inner");
    expect(doc.nodes[1]).toMatchObject({ type: "text", content: "after" });
    expect(doc.findings).toEqual([]);
  });

  it("does not close a container on a shorter fence", () => {
    const doc = parseMarkdownString("::::outer\na\n:::\nb\n::::\n");
    expect(doc.nodes).toHaveLength(1);
    expect(block(doc.nodes[0]).children).toEqual([
      expect.objectContaining({ type: "text", content: "a\n:::\nb" }),
    ]);
  });

  it("closes a container on a longer fence", () => {
    const doc = parseMarkdownString(":::box\nx\n::::\n\nafter\n");
    expect(doc.nodes).toHaveLength(2);
    expect(block(doc.nodes[0]).name).toBe("box");
    expect(doc.nodes[1]).toMatchObject({ type: "text", content: "after" });
  });

  it("reads name and attributes after five colons", () => {
    const doc = parseMarkdownString(':::::callout{title="T"}\nx\n:::::\n');
    const b = block(doc.nodes[0]);
    expect(b).toMatchObject({ name: "callout", form: "container", params: { title: "T" } });
  });

  it("closes a four-colon raw block only on four or more colons", () => {
    const doc = parseMarkdownString("::::raw\n:::\nliteral\n::::\n\nafter\n");
    expect(block(doc.nodes[0]).rawBody).toBe(":::\nliteral");
    expect(doc.nodes[1]).toMatchObject({ type: "text", content: "after" });
  });

  it("keeps HTML comments inside a four-colon raw block", () => {
    const { text } = stripHtmlComments("::::raw\n<!-- a -->\n:::\n<!-- b -->\n::::\n<!-- c -->\n");
    expect(text).toBe("::::raw\n<!-- a -->\n:::\n<!-- b -->\n::::\n\n");
  });

  it("warns for a container whose fence is never closed", () => {
    const doc = parseMarkdownString("# T\n\n::::landscape\n:::figure\nx\n:::\n:::\n");
    expect(doc.findings).toEqual([
      {
        severity: "warning",
        component: "document",
        message: "unclosed container 'landscape' (opened at line 3): close it with a '::::' line",
        line: 3,
      },
    ]);
  });

  it("warns for an unclosed raw block", () => {
    const doc = parseMarkdownString("::::raw\nx\n:::\n");
    expect(doc.findings.map((f) => f.message)).toEqual([
      "unclosed container 'raw' (opened at line 1): close it with a '::::' line",
    ]);
  });

  it("lint escalates an unclosed container to an error", () => {
    const doc = parseMarkdownString(":::note\nx\n");
    expect(escalateUnclosedFences(doc.findings)).toEqual([
      expect.objectContaining({ severity: "error", line: 1 }),
    ]);
  });

  it("does not warn about a shifted setext heading inside a four-colon raw block", () => {
    expect(parseDocument(path.join(MULTI, "setext-raw.md")).findings).toEqual([]);
  });

  it("keeps the rest of the document after a stray closing fence, with a warning", () => {
    const doc = parseMarkdownString("a\n\n::::\n\nb\n");
    expect(doc.nodes).toEqual([
      expect.objectContaining({ type: "text", content: "a\n\n::::\n\nb" }),
    ]);
    expect(doc.findings).toEqual([
      {
        severity: "warning",
        component: "document",
        message: "closing fence '::::' without an open container",
        line: 3,
      },
    ]);
  });
});
