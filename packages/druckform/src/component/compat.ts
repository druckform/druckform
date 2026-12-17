import type { z } from "zod";
import type { ComponentDef } from "../sdk/types.js";

type JsonSchema = Record<string, unknown>;

interface Param {
  schema: z.ZodType;
  /** JSON Schema of what an author may write, without `null`, which no document can write. */
  json: JsonSchema;
}

/** The defaults of the registration under which the override runs. */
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

function params(def: ComponentDef): Map<string, Param> {
  const shape = def.schema.shape as Record<string, z.ZodType>;
  const properties = (def.jsonSchema.properties ?? {}) as Record<string, JsonSchema>;
  return new Map(
    Object.entries(shape).map(([name, schema]) => [
      name,
      { schema, json: withoutNull(properties[name] ?? {}) },
    ]),
  );
}

function requiredParams(def: ComponentDef): Set<string> {
  return new Set((def.jsonSchema.required ?? []) as string[]);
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

/** Why a param rejects `text` (empty: it doesn't), or undefined when that can't be told. */
function issuesWith(param: Param, text: string): Issues | undefined {
  try {
    return param.schema.safeParse(text).error?.issues ?? [];
  } catch {
    return undefined; // an async check, or a transform that throws
  }
}

/** Texts that tell free text, whole numbers and other numbers apart. */
const SAMPLES = ["druckform sample", "1234567", "1234567.5"];

const ACCEPTS: Record<string, string> = {
  string: "text",
  number: "a number",
  integer: "an integer",
  boolean: "a boolean",
};

/** Reports an override that takes only fixed values or another type than the original. */
function otherKind(name: string, original: Param, override: Param): string | undefined {
  const isText = original.json.type === "string";
  for (const sample of SAMPLES) {
    const originalIssues = issuesWith(original, sample);
    const issues = issuesWith(override, sample);
    if (!originalIssues || !issues?.length) continue;
    const accepted = originalIssues.length === 0;
    // A sample that is only too long or too large still shows which kind of value fits.
    if (!accepted && !originalIssues.every((i) => i.code === "too_small" || i.code === "too_big")) {
      continue;
    }
    const values = fixedValues(override.json);
    if (values) {
      // A number with limits may allow no more than these values.
      if (accepted || isText) return `'${name}' only accepts ${quoted(values)}, but accepted more`;
      continue;
    }
    const [issue] = issues;
    if (issue?.code === "invalid_type") {
      const was = ACCEPTS[String(original.json.type)] ?? "something else";
      const expected = issue.expected === "int" ? "integer" : issue.expected;
      const expects = ACCEPTS[expected] ?? `a value of type ${expected}`;
      return expects === was
        ? `'${name}' expects ${expects}, but attribute values are text: use z.coerce.${expected}()`
        : `'${name}' expects ${expects}, but was ${was}`;
    }
  }
  return undefined;
}

/** True for text and numbers whose JSON Schema limits apply to the value as written. */
function isPlain(schema: z.ZodType): boolean {
  const def = schema.def as { type: string; innerType?: z.ZodType };
  if (["optional", "nullable", "default", "prefault", "readonly"].includes(def.type)) {
    return def.innerType !== undefined && isPlain(def.innerType);
  }
  return def.type === "string" || def.type === "number";
}

/** Patterns and formats, described for a message. A format's own pattern is not listed. */
function patterns(json: JsonSchema): string[] {
  return [json, ...((json.allOf ?? []) as JsonSchema[])].flatMap(({ format, pattern }) => {
    if (typeof format === "string" && format !== "starts_with" && format !== "ends_with") {
      return [`format '${format}'`];
    }
    return typeof pattern === "string" ? [`pattern '${pattern}'`] : [];
  });
}

interface Bound {
  /** Negated for upper bounds, so that a larger value is always narrower. */
  value: number;
  exclusive: boolean;
  text: string;
}

const BOUNDS = [
  { sign: 1, keys: ["minLength"] },
  { sign: -1, keys: ["maxLength"] },
  { sign: 1, keys: ["minimum", "exclusiveMinimum"] },
  { sign: -1, keys: ["maximum", "exclusiveMaximum"] },
];

const isNarrower = (a: Bound, b: Bound) =>
  a.value > b.value || (a.value === b.value && a.exclusive && !b.exclusive);

/** The tightest of the limits named by `keys`. `whole`: only whole numbers count. */
function bound(json: JsonSchema, sign: number, keys: string[], whole: boolean): Bound | undefined {
  let tightest: Bound | undefined;
  for (const key of keys) {
    const limit = json[key];
    if (typeof limit !== "number") continue;
    const exclusive = key.startsWith("exclusive");
    const value = sign * limit;
    const next: Bound = whole
      ? { value: exclusive ? Math.floor(value) + 1 : Math.ceil(value), exclusive: false, text: "" }
      : { value, exclusive, text: "" };
    next.text = `${key} ${limit}`;
    if (!tightest || isNarrower(next, tightest)) tightest = next;
  }
  return tightest;
}

/** The limits of the override that the original lacks or that are narrower. */
function narrowerLimits(original: Param, override: Param): string[] {
  if (!isPlain(original.schema) || !isPlain(override.schema)) return [];
  const isText = (p: Param) => p.json.type === "string";
  if (isText(original) !== isText(override)) return [];

  const before = patterns(original.json);
  const now = patterns(override.json);
  // Whether another pattern is narrower, or a limit already follows from one, can't be told.
  if (!before.every((p) => now.includes(p))) return [];

  const limits = now.filter((p) => !before.includes(p));
  const whole = original.json.type === "integer";
  for (const { sign, keys } of BOUNDS) {
    const next = bound(override.json, sign, keys, whole);
    const previous = bound(original.json, sign, keys, whole);
    if (!next || (previous && !isNarrower(next, previous))) continue;
    limits.push(previous ? `${next.text} instead of ${previous.text.split(" ")[1]}` : next.text);
  }
  return limits;
}

/** What a document could write for `original` but not for `override`. */
function paramProblem(name: string, original: Param, override: Param): string | undefined {
  const originalValues = fixedValues(original.json);
  if (originalValues) {
    const missing = originalValues.filter(
      (v) => issuesWith(original, v)?.length === 0 && issuesWith(override, v)?.length,
    );
    if (missing.length === 0) return undefined;
    return `missing value${missing.length > 1 ? "s" : ""} ${quoted(missing)} of '${name}'`;
  }
  const kind = otherKind(name, original, override);
  if (kind) return kind;
  // An original that takes no text, such as an uncoerced number, can't lose anything.
  if (SAMPLES.every((s) => issuesWith(original, s)?.some((i) => i.code === "invalid_type"))) {
    return undefined;
  }
  const limits = narrowerLimits(original, override);
  if (limits.length > 0) return `'${name}' is limited more: ${limits.join(", ")}`;
  // Unions, transforms and custom checks: only what a sample proves.
  const rejected = SAMPLES.find(
    (s) => issuesWith(original, s)?.length === 0 && issuesWith(override, s)?.length,
  );
  return rejected === undefined
    ? undefined
    : `'${name}' rejects the value '${rejected}', which the original accepts`;
}

/**
 * What stops a document written for `original` from working with `override`, one
 * message per problem. Only certain differences are reported: transforms, custom
 * checks, unions and changed patterns may hide more.
 */
export function compareDefs(
  original: ComponentDef,
  override: ComponentDef,
  { defaults = {}, aliasDefaults = {} }: Registration = {},
): string[] {
  const problems: string[] = [];

  const originalForm = original.meta.form ?? "container";
  const form = override.meta.form ?? "container";
  if (form !== originalForm) problems.push(`form '${form}' instead of '${originalForm}'`);

  // The document shell gets its body through a marker, not as children.
  const takesContent = original.meta.acceptsChildren && original.meta.name !== "document";
  if (takesContent && !override.meta.acceptsChildren) {
    problems.push("it does not accept content (acceptsChildren), so the content would be lost");
  }

  const overrideParams = params(override);
  const originalParams = params(original);
  for (const [name, param] of originalParams) {
    const replacement = overrideParams.get(name);
    if (replacement) {
      const problem = paramProblem(name, param, replacement);
      if (problem) problems.push(problem);
    } else if (!Object.hasOwn(aliasDefaults, name)) {
      problems.push(`missing param '${name}'`);
    }
  }

  const originalRequired = requiredParams(original);
  for (const name of requiredParams(override)) {
    if (originalRequired.has(name) || Object.hasOwn(defaults, name)) continue;
    problems.push(
      originalParams.has(name)
        ? `'${name}' is required but was optional`
        : `'${name}' is required but is not a param of the original`,
    );
  }
  return problems;
}
