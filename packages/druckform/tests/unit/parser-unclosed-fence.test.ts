import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";

const DOCS = path.resolve(import.meta.dirname, "../fixtures/documents");

describe("unclosed code fence", () => {
  it("warns with the opening line in the root file", () => {
    const doc = parseDocument(path.join(DOCS, "unclosed-fence.md"));
    expect(doc.findings).toEqual([
      {
        severity: "warning",
        component: "document",
        message: "unclosed code fence (opened at line 7)",
        file: "unclosed-fence.md",
        line: 7,
      },
    ]);
  });

  it("warns for an included file with its own root-relative path", () => {
    const doc = parseDocument(path.join(DOCS, "unclosed-fence-include.md"));
    expect(doc.findings).toEqual([
      {
        severity: "warning",
        component: "document",
        message: "unclosed code fence (opened at line 3)",
        file: "unclosed-fence-child.md",
        line: 3,
      },
    ]);
  });

  it("warns for a fence opened inside a container", () => {
    const doc = parseMarkdownString(":::note\n```\ncode\n");
    expect(doc.findings.map((f) => [f.message, f.line])).toEqual([
      ["unclosed code fence (opened at line 2)", 2],
    ]);
  });

  it("does not warn for closed fences or fences inside :::raw", () => {
    expect(parseDocument(path.join(DOCS, "closed-fence.md")).findings).toEqual([]);
    expect(parseMarkdownString("```\nx\n```\n").findings).toEqual([]);
  });
});
