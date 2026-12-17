import type { ComponentOverrideSpec, TemplateConfig } from "../sdk/types.js";
import { findKit, type KitEntry } from "./loader.js";
import { type KitLayer, quoted, withoutPrefix, withPrefix } from "./merge.js";

/** A template's `overrides` for one kit, by the kit's own component names. */
interface KitOverrides {
  /** As written: the kit's full or short name. */
  kit: string;
  components: Record<string, ComponentOverrideSpec>;
}

const ENTRY_KEYS = ["source", "defaults", "description", "example"];

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** What is wrong with one entry, or undefined. */
function entryProblem(entry: unknown): string | undefined {
  if (entry === null) {
    return "is null, but a template cannot remove a kit's component. Redraw it with 'source' or remove the entry.";
  }
  if (!isMap(entry)) return "must be a map, e.g. { source: components/finding.ts }.";
  const unknown = Object.keys(entry).find((key) => !ENTRY_KEYS.includes(key));
  if (unknown !== undefined) {
    return `has the key '${unknown}'. Allowed: ${quoted(ENTRY_KEYS)}.`;
  }
  if (Object.keys(entry).length === 0) {
    return "is empty. Set 'source' to redraw the component or 'defaults' to change its defaults.";
  }
  if ("source" in entry && (typeof entry.source !== "string" || entry.source === "")) {
    return "needs a file path as 'source', e.g. components/finding.ts.";
  }
  if ("defaults" in entry && !isMap(entry.defaults)) {
    return "needs a map of param values as 'defaults', e.g. { severity: low }.";
  }
  return undefined;
}

/** A template's checked `overrides`, whether or not their kits are active. */
export function readOverrides(config: TemplateConfig, kits: Map<string, KitEntry>): KitOverrides[] {
  const where = `Template '${config.name}'`;
  const overrides: unknown = config.overrides ?? {};
  if (!isMap(overrides)) {
    throw new Error(
      `${where}: 'overrides' must be a map of kit names, e.g. { "@acme/report-kit": { finding: { source: components/finding.ts } } }.`,
    );
  }
  const writtenAs = new Map<string, string>();
  return Object.entries(overrides).map(([kit, components]) => {
    const fullName = findKit(kit, kits)?.name ?? kit;
    const other = writtenAs.get(fullName);
    if (other !== undefined) {
      throw new Error(
        `${where}: 'overrides' names '${other}' and '${kit}', which are the same kit. Put its components under one of them.`,
      );
    }
    writtenAs.set(fullName, kit);
    if (!isMap(components)) {
      throw new Error(
        `${where}: 'overrides' for kit '${kit}' must be a map of the kit's components, e.g. { finding: { source: components/finding.ts } }.`,
      );
    }
    for (const [name, entry] of Object.entries(components)) {
      const problem = entryProblem(entry);
      if (problem) {
        throw new Error(`${where}: the override for kit '${kit}', component '${name}' ${problem}`);
      }
    }
    // Every entry was checked above.
    return { kit, components: components as Record<string, ComponentOverrideSpec> };
  });
}

/** The overrides of active kits, under the names the components have in the document. */
export function activeOverrides(
  template: string,
  overrides: KitOverrides[],
  layer: KitLayer,
  kits: Map<string, KitEntry>,
): Array<{ name: string; spec: ComponentOverrideSpec }> {
  return overrides.flatMap(({ kit: written, components }) => {
    const kit = findKit(written, kits);
    const ref = layer.refs.find((r) => r.name === kit?.name);
    if (!ref) return [];
    return Object.entries(components).map(([component, spec]) => {
      const name = withPrefix(ref.prefix, component);
      if (layer.components.get(name)?.kit !== ref) {
        const own = [...layer.components]
          .filter(([, entry]) => entry.kit === ref)
          .map(([n]) => withoutPrefix(ref, n));
        throw new Error(
          `Template '${template}' overrides '${component}', but kit ${ref.name} has no component '${component}'. ` +
            `Its components, written without a prefix: ${quoted(own)}.`,
        );
      }
      return { name, spec };
    });
  });
}
