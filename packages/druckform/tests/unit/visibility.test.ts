import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import {
  ENGINE_ATTRS,
  filterVisible,
  isHidden,
  stripEngineAttrs,
} from "../../src/parse/visibility.js";
import type { Visibility } from "../../src/sdk/types.js";

const client: Visibility = { profile: "client", includeDrafts: false };
const internal: Visibility = { profile: "internal", includeDrafts: false };
const internalDrafts: Visibility = { profile: "internal", includeDrafts: true };
const MULTI = path.resolve(import.meta.dirname, "../fixtures/documents/multi");

describe("isHidden", () => {
  it("hides audience=internal from the client profile only", () => {
    expect(isHidden({ audience: "internal" }, client)).toBe(true);
    expect(isHidden({ audience: "internal" }, internal)).toBe(false);
  });
  it("hides audience=client from the internal profile only", () => {
    expect(isHidden({ audience: "client" }, internal)).toBe(true);
    expect(isHidden({ audience: "client" }, client)).toBe(false);
  });
  it("never hides audience=all or an absent audience", () => {
    expect(isHidden({ audience: "all" }, client)).toBe(false);
    expect(isHidden({}, internal)).toBe(false);
  });
  it("hides draft unless drafts are included", () => {
    expect(isHidden({ draft: "true" }, internal)).toBe(true);
    expect(isHidden({ draft: "true" }, internalDrafts)).toBe(false);
    expect(isHidden({ draft: "" }, client)).toBe(true);
  });
  it("never hides on draft=false", () => {
    expect(isHidden({ draft: "false" }, client)).toBe(false);
  });
  it("treats the reserved names like the attributes", () => {
    expect(isHidden({}, client, "internal")).toBe(true);
    expect(isHidden({}, internal, "internal")).toBe(false);
    expect(isHidden({}, client, "draft")).toBe(true);
    expect(isHidden({}, client, "draft")).toBe(true);
    expect(isHidden({}, internalDrafts, "draft")).toBe(false);
  });
});

describe("stripEngineAttrs", () => {
  it("drops audience and draft only", () => {
    expect(ENGINE_ATTRS).toEqual(["audience", "draft"]);
    expect(stripEngineAttrs({ audience: "internal", draft: "true", title: "x" })).toEqual({
      title: "x",
    });
  });
});

describe("filterVisible", () => {
  it("drops an internal block in client and keeps text", () => {
    const doc = parseMarkdownString(":::internal\nSecret\n:::\nPublic");
    const out = filterVisible(doc.nodes, client);
    expect(JSON.stringify(out)).not.toContain("Secret");
    expect(JSON.stringify(out)).toContain("Public");
    expect(filterVisible(doc.nodes, internal)).toHaveLength(doc.nodes.length);
  });
  it("drops nested components inside a hidden draft block", () => {
    const doc = parseMarkdownString(':::draft\n:::callout{title="a"}\nx\n:::\n:::\n');
    expect(filterVisible(doc.nodes, internal)).toEqual([]);
    expect(filterVisible(doc.nodes, internalDrafts)).toHaveLength(1);
  });
  it("recurses into children of kept blocks", () => {
    const doc = parseMarkdownString(
      ':::callout{title="a"}\n:::callout{title="b" audience=internal}\ny\n:::\n:::\n',
    );
    const out = filterVisible(doc.nodes, client);
    const first = out[0];
    expect(first?.type === "component" && first.block.children).toEqual([]);
  });
  it("drops a whole include block marked audience=internal", () => {
    const doc = parseDocument(path.join(MULTI, "hidden-include.md"));
    expect(JSON.stringify(doc.nodes)).toContain("Intro");
    expect(filterVisible(doc.nodes, client)).toEqual([]);
    expect(filterVisible(doc.nodes, internal).length).toBeGreaterThan(0);
  });
});
