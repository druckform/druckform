import { z } from "zod";

/**
 * JSON Schema for a component's params, as published in the components contract.
 * `io: "input"` describes what an author may write, so params with a default stay
 * optional. `unrepresentable: "any"` keeps types JSON Schema cannot express (dates,
 * custom checks) from throwing; they come out unconstrained.
 */
export function paramsJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
    // Zod drops unknown keys silently and leaves them out of the input schema;
    // the contract says outright that they are not params.
    override: ({ jsonSchema }) => {
      if (jsonSchema.properties) jsonSchema.additionalProperties ??= false;
    },
  });
  return rest;
}
