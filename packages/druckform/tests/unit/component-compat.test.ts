import { describe, expect, it } from "vitest";
import { type ZodRawShape, z } from "zod";
import { compareDefs } from "../../src/component/compat.js";
import { paramsJsonSchema } from "../../src/component/json-schema.js";
import type { ComponentDef, ComponentMeta } from "../../src/sdk/types.js";

function def(shape: ZodRawShape, form?: ComponentMeta["form"]): ComponentDef {
  const schema = z.object(shape);
  return {
    meta: { name: "x", description: "", acceptsChildren: true, ...(form ? { form } : {}) },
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
    expect(compareDefs(original, def({ id: text, tone: text }), { id: "a", tone: "b" })).toEqual(
      [],
    );
  });
});
