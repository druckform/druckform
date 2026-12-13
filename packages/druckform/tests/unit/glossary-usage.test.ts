import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectTermUses,
  countGlossaries,
  glossaryFindings,
  glossaryKey,
} from "../../src/parse/glossary-usage.js";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type { ParsedDocument, Visibility } from "../../src/sdk/types.js";

const CLIENT: Visibility = { profile: "client", includeDrafts: false };
const INTERNAL: Visibility = { profile: "internal", includeDrafts: false };

const visible = (doc: ParsedDocument, v: Visibility): ParsedDocument => ({
  ...doc,
  nodes: filterVisible(doc.nodes, v),
});
const uses = (md: string, v: Visibility = CLIENT) =>
  collectTermUses(visible(parseMarkdownString(md), v), v);

describe("glossaryKey", () => {
  it("uses plain text of the content, or the key param", () => {
    expect(glossaryKey("*API*")).toBe("API");
    expect(glossaryKey("APIs", "API")).toBe("API");
    expect(glossaryKey("  a\n b ")).toBe("a b");
  });
});

describe("collectTermUses", () => {
  it("collects uses in source order with lines", () => {
    const r = uses("One :term[A].\n\nTwo :term[B].\n\nThree :term[C].\n");
    expect(r.map((u) => [u.key, u.line])).toEqual([
      ["A", 1],
      ["B", 3],
      ["C", 5],
    ]);
  });

  it("treats a term inside :todo as plain (internal profile)", () => {
    const md = "A :term[X] then :todo[check :term[Y]] then :term[Z].";
    expect(uses(md, INTERNAL).map((u) => [u.key, u.plain])).toEqual([
      ["X", false],
      ["Y", true],
      ["Z", false],
    ]);
  });

  it("marks plain contexts", () => {
    const md = [
      "# Head :term[H]",
      "",
      "| A :term[TH] |",
      "|---|",
      "| :term[TD] |",
      "",
      '{caption="Cap :term[CAP]"}',
      "",
      "See [link :term[L]](https://example.com) and :term[P].",
    ].join("\n");
    expect(uses(md).map((u) => [u.key, u.plain])).toEqual([
      ["H", true],
      ["TH", true],
      ["TD", false],
      ["CAP", true],
      ["L", true],
      ["P", false],
    ]);
  });

  it("skips internal content in client but keeps it in internal", () => {
    const md = [
      ":::internal",
      "Hidden :term[X].",
      ":::",
      "",
      "Note :todo[fix :term[Y]] and :term[Z].",
    ].join("\n");
    expect(uses(md, CLIENT).map((u) => u.key)).toEqual(["Z"]);
    expect(uses(md, INTERNAL).map((u) => u.key)).toEqual(["X", "Y", "Z"]);
  });

  it("reports the file relative to the root for includes", () => {
    const doc = parseDocument(
      path.resolve(import.meta.dirname, "../fixtures/documents/glossary-include/index.md"),
    );
    const r = collectTermUses(visible(doc, CLIENT), CLIENT);
    expect(r.map((u) => [u.key, u.file, u.line])).toEqual([["API", "chapters/one.md", 3]]);
  });

  it("does not collect terms that only appear in image alt text", () => {
    expect(uses("![the :term[API]](x.png)\n\n:term[SLA]\n").map((u) => u.key)).toEqual(["SLA"]);
  });
});

describe("glossaryFindings", () => {
  const f = (md: string) => glossaryFindings(visible(parseMarkdownString(md), CLIENT), CLIENT);

  it("groups an undefined term at its first use", () => {
    expect(f("# T\n\n:term[SLA] a\n\n:term[SLA] b\n\n:term[SLA] c\n")).toEqual([
      {
        severity: "warning",
        component: "term",
        message: "term 'SLA' has no glossary definition (used 3 times)",
        line: 3,
      },
    ]);
    expect(f(":term[SLA]")[0]?.message).toContain("(used once)");
  });

  it("warns on an empty key", () => {
    expect(f(":term[ ]\n")).toEqual([
      { severity: "warning", component: "term", message: "term has an empty key", line: 1 },
    ]);
  });

  it("warns about ::glossary without files", () => {
    expect(f("::glossary\n").map((x) => x.message)).toEqual([
      "::glossary is used but the frontmatter names no glossary files",
    ]);
  });

  it("warns about ::glossary with no defined used terms, and about several", () => {
    const doc = parseDocument(
      path.resolve(import.meta.dirname, "../fixtures/documents/glossary-lint/index.md"),
    );
    const base = { ...doc, nodes: [] as ParsedDocument["nodes"] };
    const gl = (n: number) =>
      Array.from({ length: n }, () => ({
        type: "component" as const,
        block: {
          name: "glossary",
          params: {},
          children: [],
          sourceLine: 0,
          form: "leaf" as const,
        },
      }));
    const msgs = (n: number) =>
      glossaryFindings({ ...base, nodes: gl(n) }, CLIENT)
        .filter((x) => x.component === "glossary" && x.severity === "warning")
        .map((x) => x.message);
    expect(msgs(1)).toContain("::glossary is used but no defined terms are used");
    expect(msgs(2)).toContain("::glossary is used more than once; terms link to the first");
    expect(countGlossaries(gl(2))).toBe(2);
  });
});
