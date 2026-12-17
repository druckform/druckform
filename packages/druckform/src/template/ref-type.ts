import type { ResolvedComponentEntry } from "../sdk/types.js";

/** Why a component without a reference type cannot write a label. */
export function missingRefType({ def, kit, replaces }: ResolvedComponentEntry): string {
  // An override of a kit's component keeps the kit's type, so declaring one has no effect.
  if (def.meta.ref !== undefined || (kit !== undefined && replaces)) {
    const ofKit = kit !== undefined ? ` of kit '${kit}'` : "";
    return `the original component${ofKit} has no reference type, and an override cannot add one`;
  }
  return "it does not declare a reference type (set meta.ref, or ref: in YAML)";
}
