import path from "node:path";
import { isPart } from "../component/part.js";
import type { KitEntry } from "../kit/loader.js";
import {
  assertNoKitParts,
  assertNotKitComponent,
  buildKitLayer,
  extendsTarget,
  type KitLayer,
  kitWarnings,
  withPrefix,
} from "../kit/merge.js";
import { activeOverrides, readOverrides } from "../kit/overrides.js";
import { collectKitRefTypes, ENGINE_REF_TYPES, kitRefKind } from "../kit/ref-types.js";
import type { KitUse } from "../kit/use.js";
import {
  assertNoProjectParts,
  assertNotProjectComponent,
  checkProjectRefTypes,
  readProjectComponents,
} from "../project/components.js";
import { type Project, ProjectError } from "../project/project.js";
import { Sandbox } from "../sandbox/sandbox.js";
import type {
  ComponentDef,
  FrontmatterSpec,
  ResolvedComponentEntry,
  ResolvedTemplate,
  StyleConfig,
} from "../sdk/types.js";
import { mergeStyle } from "../style/merge.js";
import { BUNDLED_TEMPLATES_DIR } from "./catalog.js";
import { discoverComponents } from "./discover.js";
import type { TemplateEntry } from "./loader.js";
import type { AliasEntry, ConcreteEntry, MergedEntry } from "./merged-entry.js";

/**
 * Resolve one alias entry by following `aliasOf` hops to a concrete entry.
 * Defaults merge target → … → alias (outermost last); description/example come
 * from the nearest hop that defines them.
 */
function resolveAlias(
  compName: string,
  start: AliasEntry,
  merged: Map<string, MergedEntry>,
  leafName: string,
): ConcreteEntry {
  const hops: AliasEntry[] = [];
  const seen = [compName];
  let cur: MergedEntry = start;
  while (cur.kind === "alias") {
    hops.push(cur);
    const target = merged.get(cur.aliasOf);
    if (!target) {
      throw new Error(
        `Component '${seen[seen.length - 1]}' extends '${cur.aliasOf}', which is not defined in template '${leafName}'`,
      );
    }
    if (seen.includes(cur.aliasOf)) {
      throw new Error(`Alias cycle: ${[...seen, cur.aliasOf].join(" → ")}`);
    }
    seen.push(cur.aliasOf);
    cur = target;
  }
  let aliasDefaults = { ...cur.aliasDefaults };
  for (const hop of [...hops].reverse()) aliasDefaults = { ...aliasDefaults, ...hop.defaults };
  const defaults = { ...cur.defaults, ...aliasDefaults };
  // Who wrote the default `kind`, when this is an alias of `ref`.
  const kindHop = hops.find((h) => h.defaults.kind !== undefined);
  const refKindKit = kindHop
    ? seen[seen.length - 1] === "ref"
      ? kindHop.kit
      : undefined
    : cur.refKindKit;
  const description = hops.find((h) => h.description !== undefined)?.description ?? cur.description;
  const example = hops.find((h) => h.example !== undefined)?.example ?? cur.example;
  return {
    kind: "concrete",
    sourcePath: cur.sourcePath,
    templateDir: cur.templateDir,
    defaults,
    aliasDefaults,
    ...(description !== undefined ? { description } : {}),
    ...(example !== undefined ? { example } : {}),
    ...(start.kit ? { kit: start.kit } : {}),
    ...(cur.sourceKit ? { sourceKit: cur.sourceKit } : {}),
    ...(refKindKit ? { refKindKit } : {}),
    ...(cur.keepsRefType ? { keepsRefType: cur.keepsRefType } : {}),
    // An alias overrides nothing, but its reference type is the target's.
    ...((cur.replaces ?? cur.refFallback) ? { refFallback: cur.replaces ?? cur.refFallback } : {}),
  };
}

/** True when following `entry`'s alias hops reaches `target`. */
function aliasReaches(
  entry: MergedEntry,
  target: string,
  merged: Map<string, MergedEntry>,
): boolean {
  const seen = new Set<string>();
  let cur: MergedEntry | undefined = entry;
  while (cur?.kind === "alias") {
    if (cur.aliasOf === target) return true;
    if (seen.has(cur.aliasOf)) return false;
    seen.add(cur.aliasOf);
    cur = merged.get(cur.aliasOf);
  }
  return false;
}

/** Resolve every alias reference against the fully merged chain. */
function resolveAliases(
  merged: Map<string, MergedEntry>,
  leafName: string,
): Map<string, ConcreteEntry> {
  const out = new Map<string, ConcreteEntry>();
  for (const [compName, entry] of merged) {
    out.set(
      compName,
      entry.kind === "concrete" ? entry : resolveAlias(compName, entry, merged, leafName),
    );
  }
  return out;
}

/** An entry loaded with its definition and the chain of definitions it replaced. */
interface LoadedEntry {
  def: ComponentDef;
  refType?: string;
  replaces?: ComponentDef;
}

/**
 * Loads an entry's definition and, for an override, the definition it replaced.
 * The reference type is the component's own `meta.ref`, else the replaced
 * definition's effective type (which itself falls back down the chain). A kit's
 * prefix applies to the types its own files declare. A template's override of a kit
 * component always has the kit's type.
 */
async function loadEntry(entry: ConcreteEntry, sandbox: Sandbox): Promise<LoadedEntry> {
  const def = await sandbox.load(entry);
  const inherited = entry.replaces ?? entry.refFallback;
  const replaced = inherited ? await loadEntry(inherited, sandbox) : undefined;
  const refType =
    def.meta.ref !== undefined && !entry.keepsRefType
      ? withPrefix(entry.sourceKit?.prefix, def.meta.ref)
      : replaced?.refType;
  return {
    def,
    ...(refType !== undefined ? { refType } : {}),
    ...(replaced && entry.replaces ? { replaces: replaced.def } : {}),
  };
}

/**
 * A kit component redrawn by the template in `templateDir`. Everything but the file
 * stays as in `registration`. `original` is the kit's own definition.
 */
function redraw(
  registration: ConcreteEntry,
  original: ConcreteEntry,
  source: string,
  templateDir: string,
): ConcreteEntry {
  // The new file is not the kit's and no alias, so it has neither of these.
  const { sourceKit: _kit, aliasDefaults: _alias, ...kept } = registration;
  return {
    ...kept,
    sourcePath: path.resolve(templateDir, source),
    templateDir,
    replaces: original,
    keepsRefType: true,
  };
}

/**
 * Resolves a template: `base`, then the kits named by `opts.use` in that order, then the
 * components of `opts.project`, then the rest of the `extends` chain. `opts.externalStyle` (from the
 * project and `--style`) is not merged; it only settles kits' token clashes, as a
 * template's style does. Components are loaded through `opts.sandbox`; without one, through a
 * sandbox that grants no permissions, which is left open until druckform exits.
 */
export async function resolveTemplate(
  name: string,
  allTemplates: Map<string, TemplateEntry>,
  opts: {
    kits?: Map<string, KitEntry>;
    use?: KitUse[];
    externalStyle?: StyleConfig;
    project?: Project;
    sandbox?: Sandbox;
  } = {},
): Promise<ResolvedTemplate> {
  // 1. Linearize the inheritance chain
  const chain = linearize(name, allTemplates);
  const rootName = chain[0];
  if (!rootName) throw new Error(`Empty inheritance chain for: ${name}`);
  const rootEntry = allTemplates.get(rootName);
  if (!rootEntry) throw new Error(`Template not found: ${rootName}`);
  if (rootName !== "base") {
    throw new Error(
      `Template '${name}' must extend 'base' (directly or through another template); its chain ends at '${rootName}'.`,
    );
  }

  // Before the document's `use` is read: its value may be meant for that field.
  for (const tplName of chain) {
    if (Object.hasOwn(allTemplates.get(tplName)?.config.frontmatter ?? {}, "use")) {
      throw new Error(
        `Template '${tplName}' declares the frontmatter field 'use', but druckform reads the kits of a document from that key. Rename the field.`,
      );
    }
  }

  // 2. Walk chain from root to leaf, merging components. Cross-name `extends`
  // entries are recorded as alias references and resolved only after the whole
  // chain is merged, so an alias follows a later override of its target.
  const mergedComponents = new Map<string, MergedEntry>();

  /**
   * The `replaces` field for a component about to be set under `compName` by the
   * template in `dir`: the entry currently there, unless it came from that same
   * template (a yaml entry over an auto-discovered file), which keeps what it replaced.
   */
  const replacedBy = (compName: string, dir: string): { replaces?: ConcreteEntry } => {
    const existing = mergedComponents.get(compName);
    if (!existing) return {};
    const concrete =
      existing.kind === "concrete"
        ? existing
        : resolveAlias(compName, existing, mergedComponents, name);
    if (concrete.templateDir !== dir) return { replaces: concrete };
    // An inherited alias whose target this template has already redrawn: it replaces
    // what it stood for before, and is still an alias.
    const { aliasDefaults } = concrete;
    const replaced = concrete.replaces ?? concrete.refFallback;
    if (!replaced) return {};
    return { replaces: { ...replaced, ...(aliasDefaults ? { aliasDefaults } : {}) } };
  };

  // Every component name `base` registers, aliases included. These cannot be removed.
  const baseComponentNames = new Set<string>();

  const kits = opts.kits ?? new Map<string, KitEntry>();
  const use = opts.use ?? [];
  // Set once `base` is processed, which is always first.
  let kitLayer: KitLayer | undefined;
  // `base` and the kits, before the rest of the chain changes anything.
  let kitDefinitions = new Map<string, MergedEntry>();
  // Empty until `base` is processed: what `base` registers is checked when they are read.
  let projectComponents = new Map<string, ConcreteEntry>();

  let mergedStyle: StyleConfig | undefined;
  let mergedFrontmatter: FrontmatterSpec | undefined;

  for (const tplName of chain) {
    const entry = allTemplates.get(tplName);
    if (!entry) throw new Error(`Template not found in chain: ${tplName}`);

    if (entry.config.style) mergedStyle = mergeStyle(mergedStyle, entry.config.style);
    if (entry.config.frontmatter) {
      mergedFrontmatter = { ...(mergedFrontmatter ?? {}), ...entry.config.frontmatter };
    }

    // Checked even when no kit is active, so a mistake does not wait for one.
    const overrides = readOverrides(entry.config, kits);

    // Auto-discover components from the components/ directory before processing explicit entries,
    // so explicit entries override auto-discovered ones.
    for (const [name, sourcePath] of discoverComponents(entry)) {
      if (kitLayer) {
        const source = path.relative(entry.dir, sourcePath).split(path.sep).join("/");
        assertNotKitComponent(kitLayer, tplName, name, { source });
      }
      assertNotProjectComponent(projectComponents, tplName, name);
      mergedComponents.set(name, {
        kind: "concrete",
        sourcePath,
        templateDir: entry.dir,
        defaults: {},
        ...replacedBy(name, entry.dir),
      });
    }

    // Before the template's own entries, which may freeze an alias of a kit component.
    if (kitLayer) {
      for (const { name: compName, spec } of activeOverrides(tplName, overrides, kitLayer, kits)) {
        // A source replaces the kit's definition; without one, a parent's override is refined.
        const current = (spec.source ? kitDefinitions : mergedComponents).get(compName);
        if (!current) throw new Error(`No registration for '${compName}' in '${tplName}'`);
        const registration: MergedEntry = {
          ...current,
          defaults: { ...current.defaults, ...spec.defaults },
          ...(spec.description !== undefined ? { description: spec.description } : {}),
          ...(spec.example !== undefined ? { example: spec.example } : {}),
        };
        const concrete = (e: MergedEntry) =>
          e.kind === "concrete" ? e : resolveAlias(compName, e, kitDefinitions, name);
        mergedComponents.set(
          compName,
          spec.source
            ? redraw(concrete(registration), concrete(current), spec.source, entry.dir)
            : registration,
        );
      }
    }

    for (const [compName, override] of Object.entries(entry.config.components ?? {})) {
      if (kitLayer) assertNotKitComponent(kitLayer, tplName, compName, override);
      assertNotProjectComponent(projectComponents, tplName, compName);
      if (override === null) {
        if (baseComponentNames.has(compName)) {
          throw new Error(
            `Template '${tplName}' cannot remove '${compName}': it is a component of 'base'. Override it instead.`,
          );
        }
        // Tombstone — remove an inherited component's *name* from this point in
        // the chain. Aliases that resolve through it keep the implementation they
        // reach now (frozen to a concrete entry), so hiding `callout` does not
        // take `note`/`warning`/… down with it.
        for (const [aliasName, aliasEntry] of mergedComponents) {
          if (aliasEntry.kind === "alias" && aliasReaches(aliasEntry, compName, mergedComponents)) {
            mergedComponents.set(
              aliasName,
              resolveAlias(aliasName, aliasEntry, mergedComponents, name),
            );
          }
        }
        mergedComponents.delete(compName);
        continue;
      }
      if (override.source) {
        // Total override or new component — replaces parent entirely
        const sourcePath = path.resolve(entry.dir, override.source);
        mergedComponents.set(compName, {
          kind: "concrete",
          sourcePath,
          templateDir: entry.dir,
          defaults: override.defaults ?? {},
          ...replacedBy(compName, entry.dir),
          ...(override.description !== undefined ? { description: override.description } : {}),
          ...(override.example !== undefined ? { example: override.example } : {}),
        });
      } else if (override.extends) {
        // `extends: <template>.<component>` names the parent being extended. The
        // component after the dot MAY differ from this entry's key — that is how a
        // friendly alias is declared (`note: { extends: base.callout }`). A value
        // with no dot is read as a bare component name.
        const dot = override.extends.lastIndexOf(".");
        const owner = dot >= 0 ? override.extends.slice(0, dot) : undefined;
        const writtenName = override.extends.slice(dot + 1);
        // `<kit>.<component>` finds the component whatever prefix the document gives the kit.
        // A kit's default template shares the kit's name, so only a chain member counts there.
        const ownerTemplate = owner === undefined ? undefined : allTemplates.get(owner);
        const parentName = kitLayer
          ? extendsTarget(
              { template: tplName, component: compName },
              { owner, name: writtenName },
              kitLayer,
              kits,
              mergedComponents,
              ownerTemplate !== undefined &&
                // That name is then the project's, not the template's.
                !projectComponents.has(writtenName) &&
                (ownerTemplate.origin !== "kit" || chain.includes(ownerTemplate.config.name)),
            )
          : writtenName;
        const existing = mergedComponents.get(parentName);
        if (!existing) {
          throw new Error(`Component '${compName}' extends unknown parent '${override.extends}'`);
        }
        const current = parentName === compName ? existing : mergedComponents.get(compName);
        // Carry an inherited alias's defaults/metadata forward only when it is being
        // refined in place (same target); re-pointing it at another component starts fresh.
        const carried =
          current?.kind === "alias" && (parentName === compName || current.aliasOf === parentName)
            ? current
            : undefined;
        const description =
          override.description ??
          (parentName === compName ? existing.description : carried?.description);
        const example =
          override.example ?? (parentName === compName ? existing.example : carried?.example);
        const meta = {
          ...(description !== undefined ? { description } : {}),
          ...(example !== undefined ? { example } : {}),
        };
        if (parentName === compName && existing.kind === "concrete") {
          // Same-name refinement of a concrete component: snapshot it with merged defaults.
          mergedComponents.set(compName, {
            ...existing,
            defaults: { ...existing.defaults, ...(override.defaults ?? {}) },
            ...meta,
          });
        } else {
          // An alias reference. Same-name refinement of an alias keeps its target;
          // re-declaring an alias carries its inherited defaults forward.
          const aliasOf =
            parentName === compName && existing.kind === "alias" ? existing.aliasOf : parentName;
          mergedComponents.set(compName, {
            kind: "alias",
            aliasOf,
            defaults: { ...(carried?.defaults ?? {}), ...(override.defaults ?? {}) },
            ...meta,
          });
        }
      }
      // else: component not mentioned = inherited as-is
    }

    if (tplName === "base") {
      for (const compName of mergedComponents.keys()) baseComponentNames.add(compName);

      kitLayer = buildKitLayer(use, kits, {
        components: baseComponentNames,
        ...(mergedStyle ? { style: mergedStyle } : {}),
        ...(mergedFrontmatter ? { frontmatter: mergedFrontmatter } : {}),
      });
      for (const [compName, kitEntry] of kitLayer.components) {
        mergedComponents.set(compName, kitEntry);
      }
      kitDefinitions = new Map(mergedComponents);
      if (kitLayer.refs.length > 0) {
        mergedStyle = mergeStyle(mergedStyle, {
          $schema: mergedStyle?.$schema ?? "style-v1",
          tokens: kitLayer.tokens,
        });
        mergedFrontmatter = { ...mergedFrontmatter, ...kitLayer.frontmatter };
      }
      if (opts.project) {
        projectComponents = readProjectComponents(opts.project, baseComponentNames, kitLayer);
        for (const [compName, entry] of projectComponents) mergedComponents.set(compName, entry);
      }
    }
  }

  const resolvedComponents = resolveAliases(mergedComponents, name);
  const sandbox =
    opts.sandbox ??
    new Sandbox({
      bundledDirs: [BUNDLED_TEMPLATES_DIR],
      kits: [...kits.values()],
      ...(opts.project ? { project: opts.project } : {}),
      mode: "none",
    });

  // 3. Load all component defs
  const loaded = await Promise.all(
    [...resolvedComponents.entries()].map(async ([compName, concrete]) => {
      const { sourcePath, templateDir, defaults, description, example } = concrete;
      const { def, refType, replaces } = await loadEntry(concrete, sandbox).catch(
        (err: unknown) => {
          // Also for a template's alias of a project component, whose load may fail first.
          if (templateDir !== opts.project?.dir) throw err;
          const message = err instanceof Error ? err.message : String(err);
          throw new ProjectError(`${sourcePath} cannot be loaded: ${message}`);
        },
      );
      const entry: ResolvedComponentEntry = {
        def,
        defaults,
        sourcePath,
        templateDir,
        ...(refType !== undefined ? { refType } : {}),
        ...(replaces ? { replaces } : {}),
        ...(concrete.replaces?.aliasDefaults
          ? { replacedAliasDefaults: concrete.replaces.aliasDefaults }
          : {}),
        ...(concrete.kit ? { kit: concrete.kit.name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(example !== undefined ? { example } : {}),
      };
      return [compName, entry] as const;
    }),
  );
  const kitDefs = loaded.flatMap(([compName, { def, replaces }]) => {
    const concrete = resolvedComponents.get(compName);
    // For an override, what counts is what the kit's own file declares.
    const [kit, kitDef] = concrete?.keepsRefType
      ? [concrete.replaces?.sourceKit, replaces]
      : [concrete?.sourceKit, def];
    return kit && kitDef ? [{ name: compName, kit, def: kitDef }] : [];
  });
  const defs = new Map(loaded.map(([compName, { def }]) => [compName, def]));
  assertNoKitParts(kitDefs);
  assertNoProjectParts(projectComponents, defs);
  for (const [compName, { def, defaults }] of loaded) {
    // An entry with `defaults` alone is ignored for other components.
    const written = chain.some((t) => {
      const spec = allTemplates.get(t)?.config.components?.[compName];
      return spec && !spec.source && !spec.extends && Object.keys(spec.defaults ?? {}).length > 0;
    });
    if (isPart(def) && (written || Object.keys(defaults).length > 0)) {
      throw new Error(
        `'${compName}' is a part of the page layout and has no options. Remove its \`defaults\` from template.yaml.`,
      );
    }
  }
  const kitRefTypes = collectKitRefTypes(kitDefs);
  checkProjectRefTypes(projectComponents, defs, kitLayer?.refs ?? [], kitRefTypes);
  for (const [compName, entry] of loaded) {
    const kit = resolvedComponents.get(compName)?.refKindKit;
    const { kind } = entry.defaults;
    if (kit && kind !== undefined) {
      entry.defaults = { ...entry.defaults, kind: kitRefKind(kit, kind, kitRefTypes) };
    }
  }
  // Built from the awaited array, so the order is the merge order and not the
  // order in which files happen to finish loading.
  const components: Record<string, ResolvedComponentEntry> = Object.fromEntries(loaded);

  // fig, tab and section are the engine's own: headings and tables write them.
  const refTypes = [
    ...new Set([
      ...ENGINE_REF_TYPES,
      ...Object.values(components).flatMap((c) => (c.refType !== undefined ? [c.refType] : [])),
    ]),
  ].sort();

  const leafEntry = allTemplates.get(name);
  if (!leafEntry) throw new Error(`Template not found: ${name}`);

  return {
    name,
    ...(leafEntry.config.description !== undefined
      ? { description: leafEntry.config.description }
      : {}),
    origin: leafEntry.origin,
    extendsChain: chain,
    ...(mergedStyle ? { style: mergedStyle } : {}),
    ...(mergedFrontmatter ? { frontmatter: mergedFrontmatter } : {}),
    components,
    refTypes,
    kits: kitLayer?.refs ?? [],
    warnings: kitLayer
      ? kitWarnings(kitLayer, [
          ...chain.flatMap((t) => allTemplates.get(t)?.config.style ?? []),
          ...(opts.externalStyle ? [opts.externalStyle] : []),
        ])
      : [],
  };
}

/** A template and the templates it extends, root first. */
export function linearize(name: string, allTemplates: Map<string, TemplateEntry>): string[] {
  const chain: string[] = [];
  const visited = new Set<string>();
  let current: string | undefined = name;

  while (current) {
    if (visited.has(current)) {
      throw new Error(`Circular template inheritance detected: ${[...chain, current].join(" → ")}`);
    }
    visited.add(current);
    const entry = allTemplates.get(current);
    if (!entry) throw new Error(`Template not found: ${current}`);
    // A kit template's own address, also when it was named by the kit's alias.
    chain.unshift(entry.origin === "kit" ? entry.config.name : current); // root → leaf
    current = entry.config.extends;
  }

  return chain;
}
