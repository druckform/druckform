import { z } from "zod";
import type { ComponentDef } from "../sdk/types.js";

// `doctor` fails on every problem found here, so each one must be certain. For param
// values that means a text which the original accepts and the override rejects.

type JsonSchema = Record<string, unknown>;

interface Param {
  /** Absent when the component's schema does not expose its params one by one. */
  schema?: z.ZodType;
  /** JSON Schema of what an author may write, without `null`, which no document can write. */
  json: JsonSchema;
  /** Whether JSON Schema calls the param required. */
  required: boolean;
}

/** The registration under which the override runs. */
interface Registration {
  /** They fill a param the document leaves out, so the override may require it. */
  defaults?: Record<string, string>;
  /** Set when the override replaced an alias: params the alias itself chose may be missing. */
  aliasDefaults?: Record<string, string>;
}

function withoutNull(json: JsonSchema): JsonSchema {
  const key = Array.isArray(json.anyOf) ? "anyOf" : "type";
  const options = json[key];
  if (!Array.isArray(options)) return json;
  const rest = options.filter((o) => o !== "null" && (o as JsonSchema).type !== "null");
  if (rest.length !== 1) return { ...json, [key]: rest };
  return key === "anyOf" ? (rest[0] as JsonSchema) : { ...json, type: rest[0] };
}

/** The schema that reads the params first: `z.object(…)` in `z.object(…).transform(…)`. */
function inputSchema(schema: z.ZodType): z.ZodType {
  const def = schema.def as { type: string; in?: z.ZodType };
  return def.type === "pipe" && def.in ? inputSchema(def.in) : schema;
}

/**
 * The params a document can write, or undefined when they can't be told: a preprocess
 * step may rename or fill them, and a union has several sets.
 */
function readParams(def: ComponentDef): Map<string, Param> | undefined {
  const input = inputSchema(def.schema);
  const properties = def.jsonSchema.properties as Record<string, JsonSchema> | undefined;
  if (input.def.type === "transform" || !properties) return undefined;
  const { shape } = input as { shape?: Record<string, z.ZodType> };
  const required = (def.jsonSchema.required ?? []) as string[];
  return new Map(
    Object.entries(properties).map(([name, json]) => {
      const schema = shape?.[name];
      return [
        name,
        { json: withoutNull(json), required: required.includes(name), ...(schema && { schema }) },
      ];
    }),
  );
}

/** The only values a param accepts, or undefined when there is no such list. */
function fixedValues(json: JsonSchema): string[] | undefined {
  if (Array.isArray(json.enum)) return json.enum.map(String);
  if (json.const !== undefined) return [String(json.const)];
  if (!Array.isArray(json.anyOf)) return undefined;
  const options = (json.anyOf as JsonSchema[]).map(fixedValues);
  return options.every((o) => o !== undefined) ? options.flat() : undefined;
}

function quoted(values: string[]): string {
  return values.map((v) => `'${v}'`).join(", ");
}

type Issues = z.ZodError["issues"];

/** Why `schema` rejects `value` (empty: it doesn't), or undefined when that can't be told. */
function issuesWith(schema: z.ZodType | undefined, value: unknown): Issues | undefined {
  try {
    return schema && (schema.safeParse(value).error?.issues ?? []);
  } catch {
    return undefined; // an async check, or a transform that throws
  }
}

function accepts(schema: z.ZodType | undefined, value: unknown): boolean | undefined {
  const issues = issuesWith(schema, value);
  return issues && issues.length === 0;
}

/** Whether a document must write the param. JSON Schema does not see a `catch` or preprocess. */
function isRequired({ schema, required }: Param): boolean | undefined {
  if (!required || !schema) return required;
  const filled = accepts(z.object({ param: schema }), {});
  return filled === undefined ? undefined : !filled;
}

/** The values of the limits named by `keys`, also those zod nests in `allOf`. */
function limits(params: Param[], keys: string[]): number[] {
  return params
    .flatMap(({ json }) => [json, ...((json.allOf ?? []) as JsonSchema[])])
    .flatMap((json) => keys.map((key) => json[key]))
    .filter((limit) => typeof limit === "number");
}

const around = (n: number) => [n - 1, n, n + 1];

/** Above this, a text to try costs more than the limit is worth. */
const LONGEST_TEXT = 1000;

/** Texts worth trying on both params: of several kinds, and on both sides of every limit. */
function candidates(original: Param, override: Param): string[] {
  const both = [original, override];
  const lengths = [1, ...limits(both, ["minLength", "maxLength"]).flatMap(around)].filter(
    (n) => n >= 1 && n <= LONGEST_TEXT,
  );
  const numbers = limits(both, [
    "minimum",
    "exclusiveMinimum",
    "maximum",
    "exclusiveMaximum",
  ]).flatMap(around);
  const between = numbers.flatMap((a) => numbers.map((b) => (a + b) / 2));
  // A number reads blank text as 0, but nobody writes it that way.
  const blank = original.json.type === "string" ? ["", " "] : [];
  return [
    "druckform sample",
    "1234567",
    "1234567.5",
    ...["a", "A", "1", "#", "-"].flatMap((char) => lengths.map((n) => char.repeat(n))),
    ...new Set([...numbers, ...between].map(String)),
    ...blank,
  ];
}

const TYPES: Record<string, string> = {
  number: "a number",
  int: "an integer",
  boolean: "a boolean",
};

/** What a document could write for `original` but not for `override`. */
function paramProblem(name: string, original: Param, override: Param): string | undefined {
  const rejected = (texts: string[]) =>
    texts.flatMap((text) => {
      if (!accepts(original.schema, text)) return [];
      const issues = issuesWith(override.schema, text);
      return issues?.length ? [{ text, issues }] : [];
    });

  const originalValues = fixedValues(original.json);
  if (originalValues) {
    const missing = rejected(originalValues).map(({ text }) => text);
    if (missing.length === 0) return undefined;
    return `missing value${missing.length > 1 ? "s" : ""} ${quoted(missing)} of '${name}'`;
  }

  const found = rejected(candidates(original, override));
  const [first] = found;
  if (!first) return undefined;

  const values = fixedValues(override.json);
  if (values) return `'${name}' only accepts ${quoted(values)}, but accepted more`;

  for (const { text, issues } of found) {
    const issue = issues[0];
    if (issue?.code !== "invalid_type") continue;
    const type = TYPES[issue.expected] ?? `a value of type ${issue.expected}`;
    const isNumber = issue.expected === "number" && !Number.isNaN(Number(text));
    const hint = isNumber ? ": attribute values are text, so use z.coerce.number()" : "";
    return `'${name}' expects ${type} and rejects '${text}'${hint}`;
  }

  const reasons = new Set(found.flatMap(({ issues }) => issues.map((i) => i.message)));
  const example = first.text.length > 40 ? `${first.text.slice(0, 40)}…` : first.text;
  return `'${name}' accepts less than the original, for example not '${example}' (${[...reasons].join("; ")})`;
}

function paramProblems(
  original: Map<string, Param>,
  override: Map<string, Param>,
  overrideIsOpen: boolean,
  { defaults = {}, aliasDefaults = {} }: Registration,
): string[] {
  const problems: string[] = [];
  for (const [name, param] of original) {
    const replacement = override.get(name);
    if (replacement) {
      const problem = paramProblem(name, param, replacement);
      if (problem) problems.push(problem);
    } else if (!overrideIsOpen && !Object.hasOwn(aliasDefaults, name)) {
      problems.push(`missing param '${name}'`);
    }
  }
  for (const [name, param] of override) {
    if (Object.hasOwn(defaults, name) || isRequired(param) !== true) continue;
    const before = original.get(name);
    if (!before) {
      problems.push(`'${name}' is required but is not a param of the original`);
    } else if (isRequired(before) === false) {
      problems.push(`'${name}' is required but was optional`);
    }
  }
  return problems;
}

/** Whether the body of the directive still reaches the component. */
function contentProblem({ meta: original }: ComponentDef, { meta: override }: ComponentDef) {
  // The document shell gets its body through a marker, not as children.
  if (original.name === "document") return undefined;
  if (original.chartData) {
    // A chart's body arrives as data, and the engine refuses a `chart` that does not take it.
    if (override.chartData) return undefined;
    if (override.name === original.name) {
      return "it does not take chart data (chartData), so every chart is an error";
    }
  }
  return original.acceptsChildren && !override.acceptsChildren
    ? "it does not accept content (acceptsChildren), so the content would be lost"
    : undefined;
}

/**
 * What stops a document written for `original` from working with `override`, one
 * message per problem. Differences that can't be proved are left out, e.g. between
 * two patterns or behind a preprocess step.
 */
export function compareDefs(
  original: ComponentDef,
  override: ComponentDef,
  registration: Registration = {},
): string[] {
  const problems: string[] = [];

  const originalForm = original.meta.form ?? "container";
  const form = override.meta.form ?? "container";
  if (form !== originalForm) problems.push(`form '${form}' instead of '${originalForm}'`);

  const content = contentProblem(original, override);
  if (content) problems.push(content);

  const originalParams = readParams(original);
  const params = readParams(override);
  if (originalParams && params) {
    // A loose object still receives params it does not declare.
    const isOpen = override.jsonSchema.additionalProperties !== false;
    problems.push(...paramProblems(originalParams, params, isOpen, registration));
  }
  return problems;
}
