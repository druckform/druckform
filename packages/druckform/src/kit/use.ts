import type { FrontmatterValue } from "../sdk/types.js";

/** One entry of `use:`: a kit by its full or short name, optionally under a prefix. */
export interface KitUse {
  kit: string;
  prefix?: string;
}

/** A problem with the kits that a document's `use:` or `--use` names, for its author to fix. */
export class UseError extends Error {}

/** A prefix starts a component name, so it follows the same rule. */
const PREFIX_RE = /^[A-Za-z][\w-]*$/;

function parseEntry(value: FrontmatterValue): KitUse {
  const entry = typeof value === "string" ? { kit: value } : value;
  if (Array.isArray(entry) || typeof entry.kit !== "string" || entry.kit.trim() === "") {
    throw new UseError(
      "A 'use' entry needs 'kit', the name of a kit: write `use: [consulting]` " +
        "or `use: [{ kit: consulting, prefix: c }]`.",
    );
  }
  const kit = entry.kit.trim();
  for (const key of Object.keys(entry)) {
    if (key !== "kit" && key !== "prefix") {
      throw new UseError(
        `Unknown key '${key}' in the 'use' entry for '${kit}': only 'kit' and 'prefix' are allowed.`,
      );
    }
  }
  const { prefix } = entry;
  if (prefix === undefined) return { kit };
  if (typeof prefix !== "string" || !PREFIX_RE.test(prefix)) {
    const shown = typeof prefix === "string" ? ` '${prefix}'` : "";
    throw new UseError(
      `The prefix${shown} for kit '${kit}' is not valid: it must start with a letter (a-z) and ` +
        "contain only letters, digits, '-' and '_', e.g. `prefix: acme`. Leave 'prefix' out to use none.",
    );
  }
  return { kit, prefix };
}

/** Removes repeated kits. The same kit under two prefixes is an error. */
export function dedupeUses(uses: KitUse[]): KitUse[] {
  const byKit = new Map<string, KitUse>();
  for (const use of uses) {
    const first = byKit.get(use.kit);
    if (first && first.prefix !== use.prefix) {
      throw new UseError(
        `Kit '${use.kit}' is listed twice in 'use' with different prefixes ` +
          `(${first.prefix ?? "none"} and ${use.prefix ?? "none"}). Keep one entry.`,
      );
    }
    if (!first) byKit.set(use.kit, use);
  }
  return [...byKit.values()];
}

/** The kits a document's `use:` names. Throws with a message for the document's author. */
export function parseUse(value: FrontmatterValue | undefined): KitUse[] {
  if (value === undefined) return [];
  return dedupeUses((Array.isArray(value) ? value : [value]).map(parseEntry));
}

/** The kits named by `--use`: names separated by commas, without prefixes. */
export function parseUseOption(value: string | undefined): KitUse[] {
  return parseUse((value ?? "").split(",").filter((name) => name.trim() !== ""));
}
