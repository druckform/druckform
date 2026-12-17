import { describe, expect, it } from "vitest";
import { parseUse } from "../../src/kit/use.js";

describe("parseUse", () => {
  it("returns no kits when nothing is written", () => {
    expect(parseUse(undefined)).toEqual([]);
    expect(parseUse([])).toEqual([]);
  });

  it("accepts a name, a list and entries with a prefix", () => {
    expect(parseUse("consulting")).toEqual([{ kit: "consulting" }]);
    expect(parseUse({ kit: "b", prefix: "p" })).toEqual([{ kit: "b", prefix: "p" }]);
    expect(parseUse(["a", { kit: "b", prefix: "p" }])).toEqual([
      { kit: "a" },
      { kit: "b", prefix: "p" },
    ]);
  });

  it("rejects an entry without a kit name", () => {
    expect(() => parseUse([{ prefix: "p" }])).toThrow(/'use' entry needs 'kit'/);
    expect(() => parseUse([{ kit: ["a"] }])).toThrow(/'use' entry needs 'kit'/);
    expect(() => parseUse("")).toThrow(/'use' entry needs 'kit'/);
    expect(() => parseUse([["a"]])).toThrow(/'use' entry needs 'kit'/);
  });

  it.each(["", "a b", "1a", "ä", "a:b"])("rejects the prefix '%s'", (prefix) => {
    expect(() => parseUse([{ kit: "b", prefix }])).toThrow(/prefix.*'b'.*letter/);
  });

  it("rejects a prefix that is not text", () => {
    expect(() => parseUse([{ kit: "b", prefix: ["p"] }])).toThrow(/prefix/);
  });

  it("rejects an unknown key, so a typo in prefix is not ignored", () => {
    expect(() => parseUse([{ kit: "b", prefx: "p" }])).toThrow(/'prefx'.*'kit' and 'prefix'/);
  });

  it("ignores the same kit twice, unless the prefixes differ", () => {
    expect(parseUse(["a", "a"])).toEqual([{ kit: "a" }]);
    expect(() => parseUse(["a", { kit: "a", prefix: "p" }])).toThrow(/'a'.*different prefixes/);
  });
});
