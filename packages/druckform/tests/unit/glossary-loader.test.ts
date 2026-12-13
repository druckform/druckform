import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadGlossary } from "../../src/parse/glossary.js";

const dir = path.resolve(import.meta.dirname, "../fixtures/glossary");
const load = (g: unknown) => loadGlossary({ glossary: g } as never, dir);

describe("loadGlossary", () => {
  it("merges two files in order; later wins with an override warning", () => {
    const r = load(["a.yaml", "b.yaml"]);
    expect(r.configured).toBe(true);
    expect(r.definitions.get("API")).toEqual({
      definition: "Interface for programs",
      file: "b.yaml",
    });
    expect(r.definitions.get("SLA")?.file).toBe("a.yaml");
    expect(r.findings).toEqual([
      {
        severity: "warning",
        component: "glossary",
        message: "glossary term 'API' in b.yaml overrides a.yaml",
      },
    ]);
  });

  it("accepts a single string path", () => {
    const r = load("a.yaml");
    expect(r.definitions.size).toBe(2);
    expect(r.findings).toEqual([]);
  });

  it("still loads other files when one has errors", () => {
    const r = load(["dup.yaml", "a.yaml"]);
    expect(r.definitions.size).toBe(2);
    expect(r.findings).toHaveLength(1);
  });

  const errorCase = (name: string, g: unknown, message: string) =>
    it(name, () => {
      const r = load(g);
      expect(r.findings).toEqual([{ severity: "error", component: "glossary", message }]);
      expect(r.definitions.size).toBe(0);
    });

  errorCase("non-list key", { a: "1" }, "glossary must be a file path or a list of file paths");
  errorCase("missing file", ["nope.yaml"], "glossary file not found: nope.yaml");
  errorCase(
    "top-level list",
    ["list.yaml"],
    "glossary file list.yaml must map each term to its definition",
  );
  errorCase(
    "empty definition",
    ["empty-def.yaml"],
    "glossary term 'API' in empty-def.yaml must have a text definition",
  );
  errorCase(
    "map definition",
    ["map-def.yaml"],
    "glossary term 'API' in map-def.yaml must have a text definition",
  );

  it("duplicate key reports a YAML error with a line", () => {
    const r = load(["dup.yaml"]);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0].severity).toBe("error");
    expect(r.findings[0].message).toMatch(/^glossary file dup\.yaml is not valid YAML: /);
    expect(r.findings[0].line).toBe(2);
  });

  it("collapses whitespace in headwords and definitions", () => {
    const r = load(["spaces.yaml"]);
    expect(r.definitions.get("multi word")?.definition).toBe("first line second line");
  });

  it("keeps a boolean-looking value as text", () => {
    expect(load(["bool.yaml"]).definitions.get("X")?.definition).toBe("true");
  });

  it("no glossary key gives configured false and no findings", () => {
    const r = loadGlossary({}, dir);
    expect(r.configured).toBe(false);
    expect(r.findings).toEqual([]);
  });
});
