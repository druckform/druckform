import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { linkFindings } from "../../src/parse/link-findings.js";
import { parseDocument } from "../../src/parse/parser.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type { Finding, ParsedDocument } from "../../src/sdk/types.js";

const LINKS = path.resolve(import.meta.dirname, "../fixtures/documents/links");

function check(doc: ParsedDocument, profile: "client" | "internal" = "client"): Finding[] {
  const nodes = filterVisible(doc.nodes, { profile, includeDrafts: false });
  return linkFindings({ ...doc, nodes }, profile);
}

let doc: ParsedDocument;
beforeAll(async () => {
  doc = await parseDocument(path.join(LINKS, "index.md"));
});

describe("linkFindings", () => {
  it("warns once per broken link and unresolved section reference, with file and line", () => {
    const found = check(doc).map((f) => [f.severity, f.component, f.message, f.file, f.line]);
    expect(found).toEqual([
      ["warning", "link", "link to file not included: missing.md", "a.md", 9],
      ["warning", "link", "unknown anchor: b.md#nope", "a.md", 9],
      ["warning", "link", "link to file not included: missing.md", "a.md", 15],
      ["warning", "ref", "unresolved section reference: nowhere", "a.md", 23],
      ["warning", "ref", "unresolved section reference: a_b", "a.md", 23],
    ]);
  });

  it("does not check refs of the default kind", () => {
    expect(check(doc).some((f) => f.message.includes("arch"))).toBe(false);
  });

  it("reports a link into a hidden include as hidden in the profile", async () => {
    const d = await parseDocument(path.join(LINKS, "hidden", "index.md"));
    expect(check(d).map((f) => f.message)).toEqual([
      "link target b.md is hidden in profile client",
    ]);
    expect(check(d, "internal").map((f) => f.message)).toEqual([
      "link to file not included: gone.md#nope",
    ]);
  });

  it("does not check links inside hidden content", async () => {
    const d = await parseDocument(path.join(LINKS, "hidden", "index.md"));
    expect(check(d).some((f) => f.message.includes("nope"))).toBe(false);
  });
});
