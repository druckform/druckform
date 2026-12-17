import { describe, expect, it } from "vitest";
import { type ZodRawShape, type ZodType, z } from "zod";
import { compareDefs } from "../../src/component/compat.js";
import { paramsJsonSchema } from "../../src/component/json-schema.js";
import type { ComponentDef, ComponentMeta } from "../../src/sdk/types.js";

function def(
  shape: ZodRawShape,
  form?: ComponentMeta["form"],
  meta: Partial<ComponentMeta> = {},
): ComponentDef {
  const schema = z.object(shape);
  return {
    meta: { name: "x", description: "", acceptsChildren: true, ...(form ? { form } : {}), ...meta },
    schema,
    jsonSchema: paramsJsonSchema(schema),
    render: () => "",
    requiredTokens: new Set(),
  };
}

const text = z.string();
const level = z.enum(["low", "high"]);

describe("compareDefs", () => {
  it.each<[string, ComponentDef, ComponentDef, RegExp]>([
    ["a missing param", def({ title: text }), def({}), /missing param 'title'/],
    [
      "a missing value",
      def({ severity: level }),
      def({ severity: z.enum(["high"]) }),
      /missing value 'low' of 'severity'/,
    ],
    [
      "a missing value of an optional param with a default",
      def({ severity: level.default("low") }),
      def({ severity: z.literal("high").optional() }),
      /missing value 'low' of 'severity'/,
    ],
    [
      "a param that became required",
      def({ id: text.optional() }),
      def({ id: text }),
      /'id' is required but was optional/,
    ],
    [
      "a param with a default that became required",
      def({ id: text.default("a") }),
      def({ id: text }),
      /'id' is required but was optional/,
    ],
    ["a new required param", def({}), def({ id: text }), /'id' is required but is not a param of/],
    ["another form", def({}), def({}, "leaf"), /form 'leaf' instead of 'container'/],
    [
      "fixed values where any were allowed",
      def({ x: text }),
      def({ x: level }),
      /'x' only accepts 'low', 'high'/,
    ],
  ])("reports %s once", (_case, original, override, message) => {
    const messages = compareDefs(original, override);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(message);
  });

  it("reports every difference", () => {
    const original = def({ title: text, severity: level });
    expect(compareDefs(original, def({}, "inline"))).toHaveLength(3);
  });

  it.each<[string, ComponentDef, ComponentDef]>([
    ["the same params", def({ id: text, level }), def({ id: text, level })],
    ["an extra optional param", def({}), def({ extra: text.optional(), more: text.default("") })],
    ["an extra value", def({ level }), def({ level: z.enum(["low", "high", "top"]) })],
    ["fixed values that became free", def({ level }), def({ level: text })],
    ["a required param that became optional", def({ id: text }), def({ id: text.optional() })],
    [
      "values written as a union of literals",
      def({ level }),
      def({ level: z.union([z.literal("low"), z.literal("high")]) }),
    ],
    ["the default form written out", def({}), def({}, "container")],
  ])("accepts %s", (_case, original, override) => {
    expect(compareDefs(original, override)).toEqual([]);
  });

  it("accepts a required param that the registration's defaults fill", () => {
    const original = def({ id: text.optional() });
    const defaults = { id: "a", tone: "b" };
    expect(compareDefs(original, def({ id: text, tone: text }), { defaults })).toEqual([]);
  });
});

describe("compareDefs: what a param accepts", () => {
  const compare = (original: ZodType, override: ZodType) =>
    compareDefs(def({ x: original }), def({ x: override }));
  const num = z.coerce.number();

  it.each<[string, ZodType, ZodType, RegExp]>([
    ["text → number", text, num, /'x' expects a number, but was text/],
    ["text → optional number", text.optional(), num.optional(), /expects a number/],
    ["text → uncoerced boolean", text, z.boolean(), /expects a boolean/],
    ["text → date", text, z.coerce.date(), /expects a value of type date/],
    ["text with a minimum length → number", text.min(3), num, /expects a number/],
    ["number → integer", num, num.int(), /'x' expects an integer, but was a number/],
    ["number → uncoerced number", num, z.number(), /attribute values are text.*z\.coerce/],
    ["text → number or boolean", text, z.union([num, z.boolean()]), /'x' rejects/],
    ["text → refined text", text, text.refine(() => false), /'x' rejects/],
    ["number → fixed values", num, z.enum(["1", "2"]), /'x' only accepts '1', '2'/],
    ["values → number", z.enum(["1", "auto"]), num, /missing value 'auto' of 'x'/],
    ["values → limited text", level, text.max(3), /missing value 'high' of 'x'/],
    ["values → union", level, z.union([z.literal("low"), num]), /missing value 'high' of 'x'/],
    ["a new pattern", text, text.regex(/^a/), /'x' is limited more.*pattern '\^a'/],
    ["two new patterns", text, text.regex(/^a/).regex(/b$/), /pattern '\^a', pattern 'b\$'/],
    ["a new format", text, z.email(), /format 'email'/],
    ["a new format without a pattern", text, z.url(), /format 'uri'/],
    ["a pattern next to the original's", text.regex(/^a/), text.regex(/^a/).regex(/b$/), /'b\$'/],
    ["a limit next to the original's pattern", text.regex(/^a/), text.regex(/^a/).max(9), /th 9/],
    ["a new minLength", text, text.min(1), /minLength 1/],
    ["a higher minLength", text.min(1), text.min(2), /minLength 2 instead of 1/],
    ["a new maxLength", text.default("a"), text.max(9).default("a"), /maxLength 9/],
    ["a lower maxLength", text.max(9), text.max(8).nullable(), /maxLength 8 instead of 9/],
    ["a new minimum", num, num.min(0), /minimum 0/],
    ["a higher minimum", num.min(0), num.min(1), /minimum 1 instead of 0/],
    ["a lower maximum", num.max(9), num.max(8), /maximum 8 instead of 9/],
    ["an exclusive minimum", num.min(0), num.gt(0), /exclusiveMinimum 0/],
    ["an exclusive maximum", num.max(9), num.lt(9), /exclusiveMaximum 9/],
    ["a limit on an integer", num.int(), num.int().max(5), /maximum 5/],
  ])("reports %s once", (_case, original, override, message) => {
    const messages = compare(original, override);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(message);
  });

  it.each<[string, ZodType, ZodType]>([
    ["a coerced number twice", num, num],
    ["an integer that became a number", num.int(), num],
    ["a number that became text", num, text],
    ["values that became a number", z.enum(["1", "2"]), num],
    ["values inside the new limits", level, text.min(3).max(4)],
    ["a removed pattern, format or limit", z.email().min(3).max(9), text],
    ["the same limits", text.regex(/^a/).min(1), text.regex(/^a/).min(1)],
    ["wider limits", num.min(1).lt(5), num.min(0).max(5)],
    ["an exclusive limit that means the same for integers", num.int().gt(0), num.int().min(1)],
    ["limits that became exclusive but wider", num.min(1), num.gt(0)],
    ["a param whose original never took text", z.number(), z.number().min(5)],
    ["fixed values with a fallback", text, level.catch("low")],
    ["nullable values", level.nullable(), level],
  ])("accepts %s", (_case, original, override) => {
    expect(compare(original, override)).toEqual([]);
  });

  it.each<[string, ZodType, ZodType]>([
    ["another pattern", text.regex(/^\d{4}$/), text.regex(/^\d+$/)],
    ["a pattern that became a number", text.regex(/^\d+$/), num],
    ["a pattern that became values", text.regex(/^(low|high)$/), level],
    ["a range that became values", num.int().min(1).max(2), z.enum(["1", "2"])],
    ["limits after a transform", num, z.preprocess((v) => Number(v) * 100, z.number().min(50))],
    ["an async check", text, text.refine(async () => false)],
  ])("does not guess about %s", (_case, original, override) => {
    expect(compare(original, override)).toEqual([]);
  });
});

describe("compareDefs: children", () => {
  const leaf = { acceptsChildren: false };

  it("reports an override that drops the content", () => {
    const messages = compareDefs(def({}), def({}, undefined, leaf));
    expect(messages).toEqual([expect.stringMatching(/does not accept content/)]);
  });

  it("accepts an override that newly takes content, or neither does", () => {
    expect(compareDefs(def({}, undefined, leaf), def({}))).toEqual([]);
    expect(compareDefs(def({}, undefined, leaf), def({}, undefined, leaf))).toEqual([]);
  });

  it("ignores the flag for the document shell, whose body is not passed as children", () => {
    const shell = def({}, undefined, { name: "document" });
    expect(compareDefs(shell, def({}, undefined, { name: "document", ...leaf }))).toEqual([]);
  });
});

describe("compareDefs: params an alias sets", () => {
  const original = def({ variant: level.default("low"), accent: text.optional() });

  it("does not report them as missing, but the others", () => {
    expect(compareDefs(original, def({}), { aliasDefaults: { variant: "low" } })).toEqual([
      expect.stringContaining("missing param 'accent'"),
    ]);
  });

  it("a default of a component that is no alias does not excuse a missing param", () => {
    expect(compareDefs(original, def({}), { defaults: { variant: "low" } })).toHaveLength(2);
  });
});
