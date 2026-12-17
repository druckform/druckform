import type { Finding } from "../sdk/types.js";
import type { TemplateEntry } from "../template/loader.js";
import { findKit, type KitEntry } from "./loader.js";
import type { KitUse } from "./use.js";

/** A kit that a bundled template activates because its components used to be the template's. */
interface LegacyUse extends KitUse {
  /** The bundled template. */
  template: string;
}

/**
 * The kits that the bundled templates in `chain` activate and `uses` does not name.
 * User and kit templates cannot activate kits.
 */
export function legacyUses(
  chain: string[],
  templates: Map<string, TemplateEntry>,
  uses: KitUse[],
  kits: Map<string, KitEntry>,
): LegacyUse[] {
  const fullName = (kit: string) => findKit(kit, kits)?.name ?? kit;
  const named = new Set(uses.map((use) => fullName(use.kit)));
  return chain.flatMap((template) => {
    const entry = templates.get(template);
    if (entry?.origin !== "bundled") return [];
    return (entry.config.legacyUse ?? [])
      .filter((kit) => !named.has(fullName(kit)))
      .map((kit) => ({ kit, template }));
  });
}

/** Tells the author of a document that uses `template` how to name the kit itself. */
export function legacyWarning(template: string, legacy: LegacyUse): Finding {
  const use = `\`use: [${legacy.kit}]\``;
  return {
    severity: "warning",
    component: "template",
    message:
      template === legacy.template
        ? `The template '${template}' is deprecated, because its components are now a kit. ` +
          `Add ${use} to the document and choose another template, e.g. \`template: base\`.`
        : `The template '${template}' extends '${legacy.template}', which is deprecated, because its components are now a kit. ` +
          `Add ${use} to the document and let '${template}' extend another template, e.g. \`extends: base\`.`,
  };
}
