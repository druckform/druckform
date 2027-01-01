import type { ResolvedTemplate } from "../sdk/types.js";
import type { Catalog } from "../template/catalog.js";
import { type KitEntry, kitComponentNames } from "./loader.js";
import { withPrefix } from "./merge.js";

/** Where the author can add a kit: the document itself, the one that includes it, or `--use`. */
export type UsePlace = "document" | "main document" | "option";

const MARKERS = { inline: ":", leaf: "::", container: ":::" } as const;

/** How to activate a kit in `place`. */
function activation(kit: KitEntry, place: UsePlace): string {
  const name = kit.shortName ?? kit.name;
  if (place === "option") return `\`--use ${name}\``;
  // A full name starts with `@`, which YAML needs quoted.
  return `\`use: [${kit.shortName ?? `"${name}"`}]\``;
}

/**
 * Tells the author of an unknown component which kits have it: the name to write when
 * the kit is active with a prefix, else how to add it. Empty when no kit has it.
 */
export function unknownComponentHint(
  name: string,
  catalog: Catalog,
  active: Pick<ResolvedTemplate, "kits" | "components">,
  place: UsePlace = "document",
): string {
  const having = [...catalog.kits.values()]
    .filter((kit) => kitComponentNames(kit).has(name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const sentences: string[] = [];
  const inactive: KitEntry[] = [];
  for (const kit of having) {
    const ref = active.kits.find((k) => k.name === kit.name);
    if (!ref) {
      inactive.push(kit);
      continue;
    }
    const prefixed = withPrefix(ref.prefix, name);
    const form = active.components[prefixed]?.def.meta.form ?? "container";
    // A template redrew it as a part of the page layout, so no document can write it.
    if (form === "part") continue;
    const marker = MARKERS[form];
    sentences.push(
      `It is part of ${kit.name}, which has the prefix '${ref.prefix}' here: write \`${marker}${prefixed}\`.`,
    );
  }
  if (inactive.length > 0) {
    const names = inactive.map((kit) => kit.name).join(" and ");
    const ways = inactive.map((kit) => activation(kit, place)).join(" or ");
    const where = place === "main document" ? " to the main document" : "";
    sentences.push(
      `It is ${sentences.length > 0 ? "also " : ""}part of ${names}: add ${ways}${where}.`,
    );
  }
  return sentences.join(" ");
}
