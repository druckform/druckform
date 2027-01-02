import type { ComponentDef, DocumentLayout } from "../sdk/types.js";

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

/** The LaTeX of the part `name`. Throws when the template has no such part. */
export function partLatex(parts: DocumentLayout["parts"], name: string): string {
  const latex = Object.hasOwn(parts, name) ? parts[name] : undefined;
  if (latex === undefined) {
    throw new Error(
      `The page layout uses the part '${name}', but the template has no such part. Correct the name in the page layout, or add the part to the template.`,
    );
  }
  return latex;
}

/** Whether `message` is the error of `partLatex`, which may come from another process. */
export function isMissingPartMessage(message: string): boolean {
  return /^The page layout uses the part '.*', but the template has no such part\./.test(message);
}

/**
 * The payload for a page layout in TypeScript: reading a part that doesn't exist throws
 * instead of printing "undefined". Applied in the process that runs the layout, because the
 * guard can't be sent to another one.
 */
export function guardParts(element: DocumentLayout): DocumentLayout {
  const parts = new Proxy(element.parts, {
    get(target, key) {
      // Not parts: methods of every object, such as `hasOwnProperty`, and what JSON.stringify asks for.
      const isPartName = typeof key === "string" && key !== "toJSON" && !(key in Object.prototype);
      return isPartName || Object.hasOwn(target, key)
        ? partLatex(target, String(key))
        : Reflect.get(target, key);
    },
  });
  return { ...element, parts };
}
