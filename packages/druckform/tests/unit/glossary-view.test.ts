import { describe, expect, it } from "vitest";
import { buildGlossaryView, emptyGlossaryView } from "../../src/latex/glossary-view.js";
import { glossaryKey } from "../../src/parse/glossary-usage.js";
import type { TermUse } from "../../src/parse/glossary-usage.js";
import type { GlossaryDefinition } from "../../src/parse/glossary.js";

function defs(keys: string[]): Map<string, GlossaryDefinition> {
  return new Map(keys.map((k) => [k, { definition: `def of ${k}`, file: "g.yaml" }]));
}
function uses(...list: Array<[string, boolean]>): TermUse[] {
  return list.map(([key, plain], i) => ({ key, plain, line: i + 1 }));
}

describe("buildGlossaryView", () => {
  it("sorts entries with the document language", () => {
    const v = buildGlossaryView({
      definitions: defs(["Betrieb", "Änderung", "Abnahme"]),
      uses: uses(["Betrieb", false], ["Änderung", false], ["Abnahme", false]),
      hasGlossary: true,
      keyOf: glossaryKey,
      lang: "de",
    });
    expect(v.entries.map((e) => e.key)).toEqual(["Abnahme", "Änderung", "Betrieb"]);
  });

  it("breaks collator ties by code point, independent of input order", () => {
    const a = buildGlossaryView({
      definitions: defs(["Api", "API"]),
      uses: uses(["Api", false], ["API", false]),
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    const b = buildGlossaryView({
      definitions: defs(["API", "Api"]),
      uses: uses(["API", false], ["Api", false]),
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    expect(a.entries.map((e) => e.key)).toEqual(b.entries.map((e) => e.key));
    expect(a.entries).toHaveLength(2);
  });

  it("lists only used and defined headwords", () => {
    const v = buildGlossaryView({
      definitions: defs(["API", "SLA", "KPI"]),
      uses: uses(["API", false], ["Missing", false], ["API", true]),
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    expect(v.entries.map((e) => e.key)).toEqual(["API"]);
    expect(v.lookup("SLA")).toBeUndefined();
    expect(v.lookup("Missing")).toBeUndefined();
    expect(v.lookup("API")?.definition).toBe("def of API");
  });

  it("numbers targets and use labels by sorted index", () => {
    const v = buildGlossaryView({
      definitions: defs(["SLA", "API"]),
      uses: uses(["SLA", false], ["API", false]),
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    expect(v.entries).toEqual([
      { key: "API", definition: "def of API", target: "druckgls:0", useLabel: "druckglsuse:0" },
      { key: "SLA", definition: "def of SLA", target: "druckgls:1", useLabel: "druckglsuse:1" },
    ]);
  });

  it("omits useLabel for a headword used only in plain contexts", () => {
    const v = buildGlossaryView({
      definitions: defs(["API"]),
      uses: uses(["API", true], ["API", true]),
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    expect(v.lookup("API")).toEqual({ key: "API", definition: "def of API", target: "druckgls:0" });
    expect(v.use("API", false)).toEqual({ first: true });
  });

  it("use() reports the first non-plain use once", () => {
    const v = buildGlossaryView({
      definitions: defs(["API"]),
      uses: uses(["API", true], ["API", false]),
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    expect(v.use("API", true)).toEqual({ first: false });
    expect(v.use("API", false)).toEqual({ first: true, label: "druckglsuse:0" });
    expect(v.use("API", true)).toEqual({ first: false });
    expect(v.use("API", false)).toEqual({ first: false });
  });

  it("claimTargets() is true once", () => {
    const v = buildGlossaryView({
      definitions: defs([]),
      uses: [],
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    expect(v.claimTargets()).toBe(true);
    expect(v.claimTargets()).toBe(false);
  });
});

describe("emptyGlossaryView", () => {
  it("has no entries and no glossary", () => {
    const v = emptyGlossaryView();
    expect(v.hasGlossary).toBe(false);
    expect(v.entries).toEqual([]);
    expect(v.lookup("API")).toBeUndefined();
  });
});
