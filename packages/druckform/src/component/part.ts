import type { ComponentDef } from "../sdk/types.js";

/** Whether the component is a part, which only the page layout can place. */
export function isPart(def: ComponentDef): boolean {
  return def.meta.form === "part";
}

/** The error for a document that uses the part `name` as a directive. */
export function partInTextMessage(name: string): string {
  return `'${name}' is a part of the page layout and can't be used in the text`;
}

/** Throws when a part has params or takes content: the page layout passes it neither. */
export function assertValidPart(def: ComponentDef, sourcePath: string): void {
  if (!isPart(def)) return;
  const part = `Component ${sourcePath} is a part of the page layout and can have`;
  // A schema that is no plain object, or an open one, accepts params without naming them.
  const hasNone =
    def.checks.paramNames()?.length === 0 && def.jsonSchema.additionalProperties === false;
  if (!hasNone) {
    throw new Error(
      `${part} no options. Use \`params: {}\` in YAML or \`schema = z.object({})\` in TypeScript.`,
    );
  }
  if (def.meta.acceptsChildren) {
    throw new Error(
      `${part} no content. Remove \`slots.children\` in YAML, or set \`acceptsChildren: false\` in TypeScript.`,
    );
  }
}
