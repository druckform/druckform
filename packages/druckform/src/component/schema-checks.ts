import { z } from "zod";
import type { SchemaChecks, SchemaIssues } from "../sdk/types.js";

export type { SchemaChecks, SchemaIssues };

/** The parts of a zod definition that lead to the schema it wraps. */
interface WrapperDef {
  type: string;
  in?: z.ZodType;
  innerType?: z.ZodType;
}

/**
 * The object schema whose `shape` names the params a document can write, or undefined when
 * the schema is read-only or transformed afterwards: any other wrapper may rename or fill them.
 */
function shapeOf(schema: z.ZodType): Record<string, z.ZodType> | undefined {
  let current: z.ZodType | undefined = schema;
  while (current && !("shape" in current)) {
    const { type, in: input, innerType } = current.def as WrapperDef;
    current = type === "pipe" ? input : type === "readonly" ? innerType : undefined;
  }
  return current
    ? ((current as z.ZodObject<z.ZodRawShape>).shape as Record<string, z.ZodType>)
    : undefined;
}

/** Why `schema` rejects `value` (empty: it doesn't), or undefined when that can't be told. */
function issuesWith(schema: z.ZodType, value: unknown): SchemaIssues | undefined {
  try {
    return (schema.safeParse(value).error?.issues ?? []).map((issue) => ({
      code: issue.code,
      ...("expected" in issue ? { expected: String(issue.expected) } : {}),
      message: issue.message,
      path: issue.path,
    }));
  } catch {
    return undefined; // an async check, or a transform that throws
  }
}

/** Schema checks that walk the zod schema in this process. */
export function localChecks(schema: z.ZodType): SchemaChecks {
  const param = (name: string): z.ZodType | undefined => shapeOf(schema)?.[name];
  return {
    paramNames() {
      const shape = shapeOf(schema);
      return shape && Object.keys(shape);
    },
    issues(name, value) {
      const own = param(name);
      return own && issuesWith(own, value);
    },
    // JSON Schema does not see a `catch` or preprocess, so ask zod.
    required(name) {
      const own = param(name);
      if (!own) return undefined;
      const filled = issuesWith(z.object({ param: own }), {});
      return filled === undefined ? undefined : filled.length > 0;
    },
    parse(params) {
      return schema.parse(params);
    },
  };
}
