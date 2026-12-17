import type { ComponentDef } from "../sdk/types.js";

type JsonSchema = Record<string, unknown>;

function paramSchemas(def: ComponentDef): Map<string, JsonSchema> {
  return new Map(Object.entries((def.jsonSchema.properties ?? {}) as Record<string, JsonSchema>));
}

function requiredParams(def: ComponentDef): Set<string> {
  return new Set((def.jsonSchema.required ?? []) as string[]);
}

/** The only values a param accepts, or undefined when it accepts any text. */
function fixedValues(schema: JsonSchema): string[] | undefined {
  if (Array.isArray(schema.enum)) return schema.enum.map(String);
  if (schema.const !== undefined) return [String(schema.const)];
  if (!Array.isArray(schema.anyOf)) return undefined;
  const options = (schema.anyOf as JsonSchema[]).map(fixedValues);
  return options.every((o) => o !== undefined) ? options.flat() : undefined;
}

function quoted(values: string[]): string {
  return values.map((v) => `'${v}'`).join(", ");
}

/**
 * What stops a document written for `original` from working with `override`, one
 * message per problem. `defaults` are the registration's: they fill a param the
 * document leaves out, so the override may require it.
 */
export function compareDefs(
  original: ComponentDef,
  override: ComponentDef,
  defaults: Record<string, string> = {},
): string[] {
  const problems: string[] = [];

  const originalForm = original.meta.form ?? "container";
  const form = override.meta.form ?? "container";
  if (form !== originalForm) problems.push(`form '${form}' instead of '${originalForm}'`);

  const params = paramSchemas(override);
  const originalParams = paramSchemas(original);
  for (const [name, originalSchema] of originalParams) {
    const schema = params.get(name);
    if (!schema) {
      problems.push(`missing param '${name}'`);
      continue;
    }
    const values = fixedValues(schema);
    if (!values) continue;
    const originalValues = fixedValues(originalSchema);
    if (!originalValues) {
      problems.push(`'${name}' only accepts ${quoted(values)}, but accepted any text`);
      continue;
    }
    const missing = originalValues.filter((v) => !values.includes(v));
    if (missing.length > 0) {
      problems.push(
        `missing value${missing.length > 1 ? "s" : ""} ${quoted(missing)} of '${name}'`,
      );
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
