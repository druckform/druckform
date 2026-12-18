import { describe, expect, it } from "vitest";
import { type ZodRawShape, type ZodType, z } from "zod";
import { compareDefs } from "../../src/component/compat.js";
import { paramsJsonSchema } from "../../src/component/json-schema.js";
import { localChecks } from "../../src/component/schema-checks.js";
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
    checks: localChecks(schema),
    jsonSchema: paramsJsonSchema(schema),
    render: () => "",
    requiredTokens: new Set(),
  };
}

const text = z.string();
const num = z.coerce.number();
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
    const messages = compareDefs("x", original, override);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(message);
  });

  it("reports every difference", () => {
    const original = def({ title: text, severity: level });
    expect(compareDefs("x", original, def({}, "inline"))).toHaveLength(3);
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
    expect(compareDefs("x", original, override)).toEqual([]);
  });

  it("accepts a required param that the registration's defaults fill", () => {
    const original = def({ id: text.optional() });
    const defaults = { id: "a", tone: "b" };
    expect(compareDefs("x", original, def({ id: text, tone: text }), { defaults })).toEqual([]);
  });
});

describe("compareDefs: what a param accepts", () => {
  const compare = (original: ZodType, override: ZodType) =>
    compareDefs("x", def({ x: original }), def({ x: override }));

  it.each<[string, ZodType, ZodType, RegExp]>([
    ["text → number", text, num, /'x' expects a number and rejects 'druckform sample'/],
    ["text → optional number", text.optional(), num.optional(), /expects a number/],
    ["text → uncoerced boolean", text, z.boolean(), /expects a boolean/],
    ["text → date", text, z.coerce.date(), /expects a value of type date/],
    ["text with a minimum length → number", text.min(30), num, /expects a number/],
    ["number → integer", num, num.int(), /'x' expects an integer and rejects '1234567.5'/],
    ["number → uncoerced number", num, z.number(), /rejects '1234567'.*use z\.coerce\.number/],
    ["text → number or boolean", text, z.union([num, z.boolean()]), /'x' accepts less/],
    ["text → refined text", text, text.refine(() => false), /'x' accepts less/],
    ["number → fixed values", num, z.enum(["1", "2"]), /'x' only accepts '1', '2'/],
    ["a range → fewer values", num.int().min(1).max(3), z.enum(["1", "2"]), /only accepts/],
    ["values → number", z.enum(["1", "auto"]), num, /missing value 'auto' of 'x'/],
    ["values → limited text", level, text.max(3), /missing value 'high' of 'x'/],
    ["values → union", level, z.union([z.literal("low"), num]), /missing value 'high' of 'x'/],
    ["a new pattern", text, text.regex(/^a/), /accepts less.*must match pattern \/\^a\//],
    ["two new patterns", text, text.regex(/^a/).regex(/b$/), /\/\^a\/.*\/b\$\//],
    ["a new format", text, z.email(), /Invalid email/],
    ["a new format without a pattern", text, z.url(), /Invalid URL/],
    ["a pattern next to the original's", text.regex(/^a/), text.regex(/^a/).regex(/b$/), /\/b\$/],
    ["a limit next to the original's pattern", text.regex(/^a/), text.regex(/^a/).max(9), /<=9/],
    ["a pattern next to the original's limit", text.min(30), text.regex(/^a/), /\/\^a\//],
    ["a new minLength", text, text.min(1), />=1 char/],
    ["a higher minLength", text.min(1), text.min(2), />=2 char/],
    ["a new maxLength", text.default("a"), text.max(99).default("a"), /<=99 char/],
    ["a lower maxLength", text.max(9), text.max(8).nullable(), /<=8 char/],
    ["a new minimum", num, num.min(0), />=0/],
    ["a higher minimum", num.min(0), num.min(1), />=1/],
    ["a minimum between whole numbers", num.gt(0.5), num.min(1), />=1/],
    ["a lower maximum", num.max(9), num.max(8), /<=8/],
    ["an exclusive minimum", num.min(0), num.gt(0), />0/],
    ["an exclusive maximum", num.max(9), num.lt(9), /<9/],
    ["a maximum on an integer", num.int(), num.int().max(5), /<=5/],
    ["a minimum on an integer", num.int(), num.int().min(0), /accepts less.*>=0/],
    ["a check only the override has", text.min(1), text.refine((v) => v !== "a"), /'a'/],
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
    ["a check written as a pattern", text.refine((v) => /^#/.test(v)), text.regex(/^#/)],
    ["a check written as a length", text.refine((v) => v.length > 0), text.min(1)],
    ["a check written as a minimum", num.refine((v) => v > 0), num.positive()],
    ["trimmed text written as a pattern", text.trim().min(1), text.regex(/\S/)],
    ["a length written as a pattern", text.max(20), text.regex(/^.{0,20}$/)],
    ["a pattern that implies the new limit", text.regex(/^\d{4}$/), text.regex(/^\d{4}$/).max(4)],
    ["a pattern that matches everything", text, text.regex(/.*/)],
    ["a number written as a pattern", num, text.regex(/^-?\d+(\.\d+)?$/)],
    ["a limit before a transform", text.max(4).transform(Number).pipe(z.number()), num],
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
    [
      "limits after a transform",
      num.min(1),
      z.preprocess((v) => Number(v) * 100, z.number().min(50)),
    ],
    ["an async check", text, text.refine(async () => false)],
  ])("does not guess about %s", (_case, original, override) => {
    expect(compare(original, override)).toEqual([]);
  });
});

describe("compareDefs: children", () => {
  const leaf = { acceptsChildren: false };

  it("reports an override that drops the content", () => {
    const messages = compareDefs("x", def({}), def({}, undefined, leaf));
    expect(messages).toEqual([expect.stringMatching(/does not accept content/)]);
  });

  it("accepts an override that newly takes content, or neither does", () => {
    expect(compareDefs("x", def({}, undefined, leaf), def({}))).toEqual([]);
    expect(compareDefs("x", def({}, undefined, leaf), def({}, undefined, leaf))).toEqual([]);
  });

  it("ignores the flag for the document shell, whose body is not passed as children", () => {
    expect(compareDefs("document", def({}), def({}, undefined, leaf))).toEqual([]);
  });
});

describe("compareDefs: params an alias sets", () => {
  const original = def({ variant: level.default("low"), accent: text.optional() });

  it("does not report them as missing, but the others", () => {
    expect(compareDefs("x", original, def({}), { aliasDefaults: { variant: "low" } })).toEqual([
      expect.stringContaining("missing param 'accent'"),
    ]);
  });

  it("a default of a component that is no alias does not excuse a missing param", () => {
    expect(compareDefs("x", original, def({}), { defaults: { variant: "low" } })).toHaveLength(2);
  });
});

describe("compareDefs: required params", () => {
  it.each<[string, ZodType]>([
    ["a fallback", text.catch("a")],
    ["a preprocess step that fills it", z.preprocess((v) => v ?? "a", text)],
  ])("accepts %s although JSON Schema calls the param required", (_case, param) => {
    expect(compareDefs("x", def({ id: text.optional() }), def({ id: param }))).toEqual([]);
    expect(compareDefs("x", def({}), def({ id: param }))).toEqual([]);
  });
});

describe("compareDefs: schemas that are not plain objects", () => {
  const withSchema = (schema: ZodType): ComponentDef => ({
    ...def({}),
    schema: schema as ComponentDef["schema"],
    checks: localChecks(schema),
    jsonSchema: paramsJsonSchema(schema),
  });
  const full = z.object({ id: text, title: text });
  const onlyId = z.object({ id: text });
  const same = (v: unknown) => v;

  it("compares the input of a transformed object", () => {
    const original = withSchema(full.transform(same));
    expect(compareDefs("x", original, withSchema(full.transform(same)))).toEqual([]);
    expect(compareDefs("x", original, withSchema(onlyId.transform(same)))).toEqual([
      "missing param 'title'",
    ]);
    const narrower = withSchema(z.object({ id: num, title: text }).transform(same));
    expect(compareDefs("x", original, narrower)).toEqual([
      expect.stringMatching(/'id' expects a num/),
    ]);
  });

  it("compares a read-only object", () => {
    const tone = z.string().catch("plain");
    const filled = z.preprocess((v) => v ?? "plain", text);
    for (const extra of [{ tone }, { tone: filled }]) {
      const override = withSchema(full.extend(extra).readonly());
      expect(compareDefs("x", withSchema(full.readonly()), override)).toEqual([]);
    }
    expect(compareDefs("x", withSchema(full), withSchema(onlyId.readonly()))).toEqual([
      "missing param 'title'",
    ]);
  });

  it.each<[string, ZodType]>([
    ["a preprocessed object", z.preprocess(same, onlyId)],
    ["a read-only preprocessed object", z.preprocess(same, onlyId).readonly()],
    ["a lazy object", z.lazy(() => onlyId)],
    ["an object with a fallback", onlyId.catch({ id: "a" })],
    ["an intersection", onlyId.and(z.object({ other: text }))],
    ["a union", z.union([onlyId, z.object({ other: text })])],
  ])("reports no params of %s, but lost content", (_case, schema) => {
    const wrapped = withSchema(schema);
    expect(compareDefs("x", def({ id: text, title: text }), wrapped)).toEqual([]);
    expect(compareDefs("x", wrapped, def({ more: text }))).toEqual([]);
    const leaf = { ...wrapped, meta: { ...wrapped.meta, acceptsChildren: false } };
    expect(compareDefs("x", def({ title: text }), leaf)).toEqual([
      expect.stringMatching(/does not accept content/),
    ]);
  });

  it("does not report a param that a loose object still receives", () => {
    expect(compareDefs("x", withSchema(full), withSchema(z.looseObject({ id: text })))).toEqual([]);
  });
});

describe("compareDefs: chart data", () => {
  const chart = def({}, undefined, { name: "chart", chartData: true });
  const compare = (registered: string, name: string, meta: Partial<ComponentMeta>) =>
    compareDefs(registered, chart, def({}, undefined, { name, ...meta }));
  const noChildren = { acceptsChildren: false };

  it.each([
    ["chart", "chart"],
    ["chart", "my-chart"],
    ["bar", "chart"],
  ])("'%s' with meta.name '%s' gets chart data and must take it", (registered, name) => {
    expect(compare(registered, name, { chartData: true, ...noChildren })).toEqual([]);
    for (const meta of [{}, noChildren]) {
      expect(compare(registered, name, meta)).toEqual([
        expect.stringMatching(/does not take chart data/),
      ]);
    }
  });

  it("a redrawn alias with its own meta.name gets children, not chart data", () => {
    expect(compare("bar", "bar", {})).toEqual([]);
    for (const meta of [noChildren, { chartData: true, ...noChildren }]) {
      expect(compare("bar", "bar", meta)).toEqual([
        expect.stringMatching(/does not accept content/),
      ]);
    }
  });
});
