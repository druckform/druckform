import type { TermUse } from "../parse/glossary-usage.js";
import type { GlossaryDefinition } from "../parse/glossary.js";
import type { GlossaryEntry, GlossaryView } from "../sdk/types.js";

/** Collator order, then code point, so equal-collating headwords sort deterministically. */
function sortKeys(keys: string[], lang?: string): string[] {
  const collator = new Intl.Collator(lang || "en");
  return keys.sort((a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0));
}

export function buildGlossaryView(o: {
  definitions: Map<string, GlossaryDefinition>;
  uses: TermUse[];
  hasGlossary: boolean;
  lang?: string;
}): GlossaryView {
  const used = new Set<string>();
  const linked = new Set<string>();
  for (const u of o.uses) {
    if (!o.definitions.has(u.key)) continue;
    used.add(u.key);
    if (!u.plain) linked.add(u.key);
  }
  const entries: GlossaryEntry[] = sortKeys([...used], o.lang).map((key, i) => ({
    key,
    definition: o.definitions.get(key)?.definition ?? "",
    target: `druckgls:${i}`,
    ...(linked.has(key) && { useLabel: `druckglsuse:${i}` }),
  }));
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const seen = new Set<string>();
  let claimed = false;
  return {
    hasGlossary: o.hasGlossary,
    entries,
    lookup: (key) => byKey.get(key),
    use(key, plain) {
      const entry = byKey.get(key);
      if (!entry || plain || seen.has(key)) return { first: false };
      seen.add(key);
      return entry.useLabel ? { first: true, label: entry.useLabel } : { first: true };
    },
    claimTargets() {
      if (claimed) return false;
      claimed = true;
      return true;
    },
  };
}

/** A view with no terms and no glossary, for contexts outside a document render. */
export function emptyGlossaryView(): GlossaryView {
  return buildGlossaryView({ definitions: new Map(), uses: [], hasGlossary: false });
}
