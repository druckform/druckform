import { describe, expect, it } from "vitest";
import { FRONTMATTER_SCHEMA } from "../../src/parse/frontmatter.js";
import { YAMLException, loadYaml } from "../../src/parse/yaml.js";

describe("loadYaml", () => {
  it("reads one document", () => {
    expect(loadYaml("a: 1\nb: [x, y]")).toEqual({ a: 1, b: ["x", "y"] });
  });

  it("returns undefined for an empty or comment-only source, as js-yaml 4 did", () => {
    expect(loadYaml("")).toBeUndefined();
    expect(loadYaml("  \n# only a comment\n")).toBeUndefined();
  });

  it("rejects several documents", () => {
    expect(() => loadYaml("a: 1\n---\nb: 2")).toThrow(YAMLException);
  });

  it("keeps the frontmatter schema: only plain booleans and nulls are typed", () => {
    expect(
      loadYaml('a: true\nb: "true"\nc: 1.5\nd: ~\ne: yes\nf: 2026-01-01', {
        schema: FRONTMATTER_SCHEMA,
      }),
    ).toEqual({ a: true, b: "true", c: "1.5", d: null, e: "yes", f: "2026-01-01" });
  });
});
