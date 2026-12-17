import type { ComponentDef } from "../sdk/types.js";
import type { KitRef } from "../template/merged-entry.js";
import { KitClashError, prefixHint, withoutPrefix, withPrefix } from "./merge.js";
import { UseError } from "./use.js";

/** Types the engine and `base` write themselves. */
export const ENGINE_REF_TYPES: readonly string[] = ["fig", "tab", "section"];

/**
 * The reference types each kit's own component files declare, without prefix.
 * Throws when one is the engine's, or when two kits share one after prefixing.
 */
export function collectKitRefTypes(
  components: Iterable<{ name: string; kit: KitRef; def: ComponentDef }>,
): Map<string, Set<string>> {
  const declaredTypes = new Map<string, Set<string>>();
  const owners = new Map<string, KitRef>();
  for (const { name, kit, def } of components) {
    const declared = def.meta.ref;
    if (declared === undefined) continue;
    if (ENGINE_REF_TYPES.includes(declared)) {
      throw new UseError(
        `Kit '${kit.name}': component '${withoutPrefix(kit, name)}' declares the reference type '${declared}', which druckform uses itself. ` +
          "Choose another `ref`, e.g. the component's name.",
      );
    }
    const type = withPrefix(kit.prefix, declared);
    const owner = owners.get(type);
    if (owner && owner.name !== kit.name) {
      throw new KitClashError(
        `Kits '${owner.name}' and '${kit.name}' both declare the reference type '${type}'. ${prefixHint(owner, kit)}`,
      );
    }
    owners.set(type, kit);
    declaredTypes.set(kit.name, (declaredTypes.get(kit.name) ?? new Set()).add(declared));
  }
  return declaredTypes;
}

/**
 * The default `kind` a kit wrote for an alias of `ref`, as the document names the
 * type: a type the kit declares itself carries the kit's prefix.
 */
export function kitRefKind(
  kit: KitRef,
  kind: string,
  declaredTypes: ReadonlyMap<string, ReadonlySet<string>>,
): string {
  return declaredTypes.get(kit.name)?.has(kind) ? withPrefix(kit.prefix, kind) : kind;
}
