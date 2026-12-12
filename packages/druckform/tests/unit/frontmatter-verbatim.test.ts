import path from "node:path";
import { describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { applyFrontmatterDataDefaults, extractFrontmatter } from "../../src/parse/frontmatter.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import type { RenderCtx, StyleConfig } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };

function extract(body: string) {
  return extractFrontmatter(["---", ...body.split("\n"), "---", "x"]);
}

describe("frontmatter values are kept as written", () => {
  it("keeps scalars as written", () => {
    const expected = { version: "1.0", v2: "1.10", date: "2026-12-11", n: "0x1F" };
    const r = extract("version: 1.0\nv2: 1.10\ndate: 2026-12-11\nn: 0x1F");
    expect(r.frontmatter).toEqual(expected);
    expect(r.frontmatterData).toEqual(expected);
  });

  it("normalises booleans", () => {
    const r = extract("a: True\nb: TRUE\nc: true\nd: False\ne: yes");
    expect(r.frontmatter).toEqual({ a: "true", b: "true", c: "true", d: "false", e: "yes" });
    expect(r.frontmatterData).toEqual(r.frontmatter);
  });

  it("drops empty and null values", () => {
    const r = extract("a:\nb: null\nc: ~\nd: NULL\ne: kept");
    expect(r.frontmatter).toEqual({ e: "kept" });
    expect(r.frontmatterData).toEqual({ e: "kept" });
  });

  it("joins scalar lists in the string map", () => {
    const r = extract("keywords: [a, b]");
    expect(r.frontmatter.keywords).toBe("a, b");
    expect(r.frontmatterData.keywords).toEqual(["a", "b"]);
  });

  it("keeps lists of maps only in the data view", () => {
    const r = extract(
      [
        "changelog:",
        "  - version: 1.0",
        "    change: x",
        "  - version: 1.1",
        "    date: 2026-12-11",
        "    change: y",
      ].join("\n"),
    );
    expect("changelog" in r.frontmatter).toBe(false);
    expect(r.frontmatterData.changelog).toEqual([
      { version: "1.0", change: "x" },
      { version: "1.1", date: "2026-12-11", change: "y" },
    ]);
  });

  it("removes nulls inside lists and maps", () => {
    const r = extract("l: [a, null, b]\nm: { x: ~, y: z }");
    expect(r.frontmatterData.l).toEqual(["a", "b"]);
    expect(r.frontmatterData.m).toEqual({ y: "z" });
  });

  it("applies template defaults to the data view", () => {
    const spec = { toc: { default: "false" } };
    expect(applyFrontmatterDataDefaults(spec, { title: "T" })).toEqual({
      toc: "false",
      title: "T",
    });
    expect(applyFrontmatterDataDefaults(spec, { toc: "true" })).toEqual({ toc: "true" });
  });

  it("keeps quoted values exactly as written", () => {
    const r = extract(
      ['a: "true"', 'b: "True"', 't: "null"', 'u: "~"', 'v: ""', "w: 'false'"].join("\n"),
    );
    const expected = { a: "true", b: "True", t: "null", u: "~", v: "", w: "false" };
    expect(r.frontmatter).toEqual(expected);
    expect(r.frontmatterData).toEqual(expected);
  });

  it("keeps empty lists out of the string map", () => {
    const r = extract("tags: []");
    expect("tags" in r.frontmatter).toBe(false);
    expect(r.frontmatterData.tags).toEqual([]);
  });

  it("keeps nested lists data-only", () => {
    const r = extract("x: [a, [b]]");
    expect("x" in r.frontmatter).toBe(false);
    expect(r.frontmatterData.x).toEqual(["a", ["b"]]);
  });

  it("parseMarkdownString exposes frontmatterData", () => {
    const doc = parseMarkdownString("---\nversion: 1.10\n---\nBody");
    expect(doc.frontmatter.version).toBe("1.10");
    expect(doc.frontmatterData?.version).toBe("1.10");
  });

  it("composer passes frontmatterData into the render context", async () => {
    const base = await resolveTemplate("base", loadAllTemplates(BUNDLED));
    const docEntry = base.components.document;
    if (!docEntry) throw new Error("base has no document shell");
    let captured: RenderCtx | undefined;
    const template = {
      ...base,
      components: {
        ...base.components,
        document: {
          ...docEntry,
          def: {
            ...docEntry.def,
            render: (...args: Parameters<typeof docEntry.def.render>) => {
              captured = args[2];
              return docEntry.def.render(...args);
            },
          },
        },
      },
    };
    const doc = parseMarkdownString("---\nchangelog:\n  - version: 1.0\n    change: x\n---\nBody");
    composeDocument(doc, template, style, new Map(), "/a");
    expect(captured?.frontmatterData.changelog).toEqual([{ version: "1.0", change: "x" }]);
    expect(captured?.frontmatterData.toc).toBe("false");
  });
});
