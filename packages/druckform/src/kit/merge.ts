import path from "node:path";
import type {
  ComponentDef,
  ComponentOverrideSpec,
  Finding,
  FrontmatterSpec,
  StyleConfig,
} from "../sdk/types.js";
import { tokenMacro } from "../style/compiler.js";
import { discoverComponents } from "../template/discover.js";
import type { KitRef, MergedEntry } from "../template/merged-entry.js";
import { findKit, type KitEntry } from "./loader.js";
import { dedupeUses, type KitUse, UseError } from "./use.js";

/** Two active kits use one name; a prefix for one of them settles it. */
export class KitClashError extends UseError {}

/** A template has its own entry for a component of an active kit. */
export class OwnEntryClashError extends UseError {}

/** Types the engine and `base` write themselves. */
export const ENGINE_REF_TYPES: readonly string[] = ["fig", "tab", "section"];

/** What `base` defines; kits may add to it but not change it. */
export interface BaseLayer {
  components: ReadonlySet<string>;
  style?: StyleConfig;
  frontmatter?: FrontmatterSpec;
}

/** What the active kits add between `base` and the rest of the template chain. */
export interface KitLayer {
  refs: KitRef[];
  /** By the name a document writes, prefix included, in `use` order. */
  components: Map<string, MergedEntry>;
  tokens: { colors: Record<string, string>; spacing: Record<string, string> };
  frontmatter: FrontmatterSpec;
  tokenClashes: TokenClash[];
}

/** Two kits that set one token; the first one's value is used. */
interface TokenClash {
  warning: Finding;
  /** The token whose value a template can set to settle the clash; absent when that does not help. */
  settledBy?: { group: TokenGroup; token: string };
}

type TokenGroup = "colors" | "spacing";

/** A kit's token, as found by its LaTeX name. */
interface TokenOwner {
  kit: string;
  group: TokenGroup;
  token: string;
  value: string;
}

/** `name` as a document writes it when its kit has `prefix`. */
export function withPrefix(prefix: string | undefined, name: string): string {
  return prefix === undefined ? name : `${prefix}-${name}`;
}

/** `name` as the kit itself writes it. */
export function withoutPrefix(kit: KitRef, name: string): string {
  return kit.prefix === undefined ? name : name.slice(kit.prefix.length + 1);
}

/** Tells the author how to use both kits: `first` as it is, `kit` under a new prefix. */
function prefixHint(first: KitRef, kit: KitRef): string {
  const firstEntry =
    first.prefix === undefined
      ? `"${first.name}"`
      : `{ kit: "${first.name}", prefix: ${first.prefix} }`;
  const other = kit.prefix === undefined ? "a prefix" : "another prefix";
  return `Give one of them ${other}, e.g. \`use: [${firstEntry}, { kit: "${kit.name}", prefix: kit2 }]\`, and write its components as \`:::kit2-<name>\`.`;
}

export function quoted(names: string[]): string {
  return names.map((n) => `'${n}'`).join(", ");
}

/** The kits named by `use`, each once. Short and full names count as the same kit. */
function activeKits(
  uses: KitUse[],
  kits: Map<string, KitEntry>,
): Array<{ kit: KitEntry; ref: KitRef }> {
  const found = new Map<string, KitEntry>();
  const byFullName = uses.map((use) => {
    const kit = findKit(use.kit, kits);
    if (!kit) {
      const available = [...kits.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        // YAML needs quotes around a full name, because it starts with '@'.
        .map(({ name, shortName }) => (shortName ? `${shortName} (${name})` : `"${name}"`));
      throw new UseError(
        `Kit '${use.kit}' is not available. ` +
          (available.length > 0
            ? `Available kits: ${available.join(", ")}.`
            : "No kits are available."),
      );
    }
    found.set(kit.name, kit);
    return { ...use, kit: kit.name };
  });
  return dedupeUses(byFullName).flatMap(({ kit: name, prefix }) => {
    const kit = found.get(name);
    return kit ? [{ kit, ref: { name, ...(prefix !== undefined ? { prefix } : {}) } }] : [];
  });
}

/** The component a kit's alias points at, under the name it has in the document. */
function aliasTarget(
  kit: KitEntry,
  ref: KitRef,
  alias: string,
  target: string,
  ownNames: ReadonlySet<string>,
  baseNames: ReadonlySet<string>,
): string {
  const dot = target.lastIndexOf(".");
  const owner = dot >= 0 ? target.slice(0, dot) : undefined;
  const name = target.slice(dot + 1);
  const namesKit = owner === undefined || owner === kit.name || owner === kit.shortName;
  if (namesKit && ownNames.has(name)) return withPrefix(ref.prefix, name);
  if ((owner === undefined || owner === "base") && baseNames.has(name)) return name;
  throw new UseError(
    `Kit '${kit.name}': component '${alias}' extends '${target}', but a kit can extend only its own ` +
      "components (`extends: <name>`) and those of base (`extends: base.<name>`).",
  );
}

/** One kit's components, renamed for its prefix. */
function kitComponents(
  kit: KitEntry,
  ref: KitRef,
  baseNames: ReadonlySet<string>,
): Map<string, MergedEntry> {
  const discovered = discoverComponents(kit);
  const declared = Object.entries(kit.config.components ?? {});
  const ownNames = new Set([...discovered.keys(), ...declared.map(([name]) => name)]);

  for (const name of ownNames) {
    if (baseNames.has(name)) {
      throw new UseError(
        `Kit '${kit.name}' cannot define '${name}': it is a component of 'base'. Choose another name in the kit.`,
      );
    }
    if (baseNames.has(withPrefix(ref.prefix, name))) {
      throw new UseError(
        `The prefix '${ref.prefix}' for kit '${kit.name}' turns '${name}' into '${withPrefix(ref.prefix, name)}', ` +
          "which is a component of 'base'. Choose another prefix.",
      );
    }
  }

  const concrete = (sourcePath: string) =>
    ({ kind: "concrete", sourcePath, templateDir: kit.dir, sourceKit: ref, kit: ref }) as const;
  const out = new Map<string, MergedEntry>();
  for (const [name, sourcePath] of discovered) {
    out.set(withPrefix(ref.prefix, name), { ...concrete(sourcePath), defaults: {} });
  }
  for (const [name, spec] of declared) {
    const meta = {
      defaults: spec.defaults ?? {},
      ...(spec.description !== undefined ? { description: spec.description } : {}),
      ...(spec.example !== undefined ? { example: spec.example } : {}),
    };
    if (spec.source) {
      const sourcePath = path.resolve(kit.dir, spec.source);
      out.set(withPrefix(ref.prefix, name), { ...concrete(sourcePath), ...meta });
    } else if (spec.extends) {
      const aliasOf = aliasTarget(kit, ref, name, spec.extends, ownNames, baseNames);
      out.set(withPrefix(ref.prefix, name), { kind: "alias", aliasOf, kit: ref, ...meta });
    }
  }
  return out;
}

function tokenWarning(message: string): Finding {
  return { severity: "warning", component: "use", message };
}

/** Adds a kit's tokens to the layer. The first kit that sets a token wins. */
function addTokens(
  kit: KitEntry,
  base: BaseLayer,
  layer: KitLayer,
  owners: Map<string, TokenOwner>,
): void {
  // Compared by LaTeX macro: `accent` and `Accent`, or a colour and a length of one
  // name, would define the same macro twice.
  const baseMacros = new Set(
    Object.keys({ ...base.style?.tokens.colors, ...base.style?.tokens.spacing }).map(tokenMacro),
  );
  for (const group of ["colors", "spacing"] as const) {
    for (const [token, value] of Object.entries(kit.config.tokens?.[group] ?? {})) {
      const macro = tokenMacro(token);
      if (baseMacros.has(macro)) {
        throw new UseError(
          `Kit '${kit.name}' cannot set the token '${token}': 'base' defines it (upper and lower case of the first letter count as the same). Choose another token name in the kit.`,
        );
      }
      const first = owners.get(macro);
      if (!first) {
        owners.set(macro, { kit: kit.name, group, token, value });
        layer.tokens[group][token] = value;
      } else if (first.token !== token || first.group !== group) {
        layer.tokenClashes.push({
          warning: tokenWarning(
            `The token '${first.token}' (${first.group}) in kit '${first.kit}' and the token '${token}' (${group}) in kit '${kit.name}' ` +
              `have the same LaTeX name. '${first.kit}' comes first in 'use', so only '${first.token}' is defined. ` +
              "Rename the token in one of the kits.",
          ),
        });
      } else if (first.value.toLowerCase() !== value.toLowerCase()) {
        layer.tokenClashes.push({
          settledBy: { group, token },
          warning: tokenWarning(
            `The token '${token}' is ${first.value} in kit '${first.kit}' and ${value} in kit '${kit.name}'. ` +
              `'${first.kit}' comes first in 'use', so ${first.value} applies. ` +
              "To choose another value, set the token in the template's style or with --style.",
          ),
        });
      }
    }
  }
}

/** Adds a kit's frontmatter fields to the layer. Two kits may share an identical field. */
function addFrontmatter(
  kit: KitEntry,
  base: BaseLayer,
  layer: KitLayer,
  owners: Map<string, string>,
): void {
  const shape = (field: FrontmatterSpec[string] | undefined) =>
    JSON.stringify([field?.type ?? "string", field?.required ?? false, field?.default ?? null]);
  for (const [name, field] of Object.entries(kit.config.frontmatter ?? {})) {
    if (Object.hasOwn(base.frontmatter ?? {}, name)) {
      throw new UseError(
        `Kit '${kit.name}' cannot declare the frontmatter field '${name}': 'base' defines it. Remove it from kit.yaml or choose another name.`,
      );
    }
    const owner = owners.get(name);
    if (owner === undefined) {
      owners.set(name, kit.name);
      layer.frontmatter[name] = field;
    } else if (shape(layer.frontmatter[name]) !== shape(field)) {
      throw new UseError(
        `Kits '${owner}' and '${kit.name}' declare the frontmatter field '${name}' differently, so they cannot be used together. ` +
          "Remove one from 'use', or give the field the same type, required and default in both kits.",
      );
    }
  }
}

/** Merges the kits named by `use`, checking them against `base` and against each other. */
export function buildKitLayer(
  uses: KitUse[],
  kits: Map<string, KitEntry>,
  base: BaseLayer,
): KitLayer {
  const layer: KitLayer = {
    refs: [],
    components: new Map(),
    tokens: { colors: {}, spacing: {} },
    frontmatter: {},
    tokenClashes: [],
  };
  const tokenOwners = new Map<string, TokenOwner>();
  const fieldOwners = new Map<string, string>();

  for (const { kit, ref } of activeKits(uses, kits)) {
    const components = kitComponents(kit, ref, base.components);
    const clashes = [...components.keys()].filter((name) => layer.components.has(name));
    const first = clashes[0] !== undefined ? layer.components.get(clashes[0])?.kit : undefined;
    if (first) {
      const shared = clashes.filter((name) => layer.components.get(name)?.kit === first);
      throw new KitClashError(
        `Kits '${first.name}' and '${kit.name}' both define ${quoted(shared)}. ${prefixHint(first, ref)}`,
      );
    }
    for (const [name, entry] of components) layer.components.set(name, entry);
    addTokens(kit, base, layer, tokenOwners);
    addFrontmatter(kit, base, layer, fieldOwners);
    layer.refs.push(ref);
  }
  return layer;
}

/** The layer's warnings, without clashes that a style in `styles` settles. */
export function kitWarnings(layer: KitLayer, styles: StyleConfig[]): Finding[] {
  return layer.tokenClashes
    .filter(
      ({ settledBy: s }) =>
        !s || !styles.some((style) => Object.hasOwn(style.tokens?.[s.group] ?? {}, s.token)),
    )
    .map(({ warning }) => warning);
}

/**
 * The name under which a template's `extends: <owner>.<name>` finds its component.
 * When `owner` is a kit, the component must be that kit's, so a component of the
 * same name from another kit is never used instead. `ownerIsTemplate`: a template
 * also goes by that name, and the component may be the template's.
 */
export function extendsTarget(
  alias: { template: string; component: string },
  { owner, name }: { owner: string | undefined; name: string },
  layer: KitLayer,
  kits: Map<string, KitEntry>,
  registered: ReadonlyMap<string, MergedEntry>,
  ownerIsTemplate: boolean,
): string {
  const kit = owner === undefined ? undefined : findKit(owner, kits);
  if (!kit) return name;
  const ref = layer.refs.find((r) => r.name === kit.name);
  if (ref) {
    const prefixed = withPrefix(ref.prefix, name);
    if (layer.components.get(prefixed)?.kit === ref) return prefixed;
  }
  if (ownerIsTemplate && registered.has(name) && !layer.components.has(name)) return name;
  const where = `Template '${alias.template}': component '${alias.component}' extends '${owner}.${name}', but kit '${kit.name}'`;
  throw new Error(
    ref
      ? `${where} has no component '${name}'. Check the name in the kit's components.`
      : `${where} is not active. Add it to 'use', e.g. \`use: ["${kit.name}"]\`, or remove the component.`,
  );
}

/** A map as YAML on one line. */
function flowMap(map: Record<string, unknown>): string {
  const pairs = Object.entries(map).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  return `{ ${pairs.join(", ")} }`;
}

/** `spec` as an `overrides` entry, when it only refines the component `names` stand for. */
function refinement(spec: ComponentOverrideSpec, names: string[]): string | undefined {
  const target = spec.extends?.slice(spec.extends.lastIndexOf(".") + 1);
  if (spec.source || (target !== undefined && !names.includes(target))) return undefined;
  const { defaults, description, example } = spec;
  const parts = [
    ...(defaults ? [`defaults: ${flowMap(defaults)}`] : []),
    ...(description !== undefined ? [`description: ${JSON.stringify(description)}`] : []),
    ...(example !== undefined ? [`example: ${JSON.stringify(example)}`] : []),
  ];
  if (parts.length > 0) return `{ ${parts.join(", ")} }`;
  return target !== undefined ? "{ defaults: { <param>: <value> } }" : undefined;
}

/**
 * Throws when a template registers a name that belongs to an active kit. `spec` is its
 * entry in template.yaml; for an auto-discovered file, the entry that would name it.
 */
export function assertNotKitComponent(
  layer: KitLayer,
  template: string,
  name: string,
  spec: ComponentOverrideSpec | null,
): void {
  const kit = layer.components.get(name)?.kit;
  if (!kit) return;
  const localName = withoutPrefix(kit, name);
  const override = (entry: string) =>
    `under \`overrides: { "${kit.name}": { ${localName}: ${entry} } }\` in template.yaml`;
  const redraw = override(`{ source: ${spec?.source ?? `components/${localName}.ts`} }`);
  if (spec === null) {
    throw new OwnEntryClashError(
      `Template '${template}' cannot remove '${name}': it is a component of the active kit '${kit.name}', ` +
        `and a kit's components cannot be removed. Delete the entry, or redraw the component ${redraw}.`,
    );
  }
  const refined = refinement(spec, [name, localName]);
  throw new OwnEntryClashError(
    `Template '${template}' has its own entry for '${name}', which is a component of the active kit '${kit.name}'. ` +
      (refined
        ? `To change its defaults or texts, declare it ${override(refined)} instead.`
        : `To redraw it, declare it ${redraw} instead. ` +
          "To keep both, rename the template's component or give the kit another prefix in 'use'."),
  );
}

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
