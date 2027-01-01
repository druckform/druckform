import { isPart } from "../component/part.js";
import { isReservedName } from "../kit/loader.js";
import { type KitLayer, withPrefix } from "../kit/merge.js";
import { ENGINE_REF_TYPES } from "../kit/ref-types.js";
import type { ComponentDef } from "../sdk/types.js";
import { scanComponentFiles } from "../template/discover.js";
import type { ConcreteEntry, KitRef } from "../template/merged-entry.js";
import { type Project, ProjectError, projectFolder } from "./project.js";

/** A project component clashes with an active kit; a prefix for the kit settles it. */
export class ProjectClashError extends ProjectError {}

type ProjectComponents = ReadonlyMap<string, ConcreteEntry>;

function describe(name: string, { sourcePath }: ConcreteEntry): string {
  return `The project component '${name}' (${sourcePath})`;
}

function prefixHint(kit: KitRef): string {
  const prefix = kit.prefix === undefined ? "a prefix" : "another prefix";
  return `Give the kit ${prefix}, e.g. \`use: [{ kit: "${kit.name}", prefix: kit2 }]\``;
}

function scan(project: Project): Map<string, string> {
  projectFolder(project, "components");
  try {
    return scanComponentFiles({ dir: project.dir, config: {} });
  } catch (err) {
    throw new ProjectError(err instanceof Error ? err.message : String(err));
  }
}

/** The components of the project's `components/`, checked against `base` and the active kits. */
export function readProjectComponents(
  project: Project,
  baseNames: ReadonlySet<string>,
  kitLayer: KitLayer,
): Map<string, ConcreteEntry> {
  const components = new Map<string, ConcreteEntry>();
  for (const [name, sourcePath] of scan(project)) {
    const entry: ConcreteEntry = {
      kind: "concrete",
      sourcePath,
      templateDir: project.dir,
      defaults: {},
    };
    // First, because `base` has components with reserved names.
    if (isReservedName(name)) {
      throw new ProjectError(
        `${describe(name, entry)} uses a name that is reserved by druckform. Choose another name.`,
      );
    }
    if (baseNames.has(name)) {
      throw new ProjectError(
        `${describe(name, entry)} has the name of a component of 'base'. Rename it, or redraw '${name}' in a project template.`,
      );
    }
    const kit = kitLayer.components.get(name)?.kit;
    if (kit) {
      throw new ProjectClashError(
        `${describe(name, entry)} has the name of a component of the active kit '${kit.name}'. ` +
          `${prefixHint(kit)}, or delete the project component and redraw the kit's under \`overrides\` in a template.`,
      );
    }
    components.set(name, entry);
  }
  return components;
}

/** Throws when a template has a file or an entry, also a null one, for a project component. */
export function assertNotProjectComponent(
  components: ProjectComponents,
  template: string,
  name: string,
): void {
  const entry = components.get(name);
  if (!entry) return;
  throw new ProjectError(
    `${describe(name, entry)} has the name of a component of the template '${template}'. Rename one of them.`,
  );
}

/** Throws when a project component is a part of the page layout. */
export function assertNoProjectParts(
  components: ProjectComponents,
  defs: ReadonlyMap<string, ComponentDef>,
): void {
  for (const [name, entry] of components) {
    const def = defs.get(name);
    if (!def || !isPart(def)) continue;
    throw new ProjectError(
      `${describe(name, entry)} is a part of the page layout, which belongs to a template. Move it to the components of a project template.`,
    );
  }
}

/**
 * Throws when a project component declares a reference type of the engine or of an active
 * kit. `kitTypes`: the types each kit declares, by kit name and without prefix.
 */
export function checkProjectRefTypes(
  components: ProjectComponents,
  defs: ReadonlyMap<string, ComponentDef>,
  kits: KitRef[],
  kitTypes: ReadonlyMap<string, ReadonlySet<string>>,
): void {
  for (const [name, entry] of components) {
    const type = defs.get(name)?.meta.ref;
    if (type === undefined) continue;
    const declares = `${describe(name, entry)} declares the reference type '${type}'`;
    if (ENGINE_REF_TYPES.includes(type)) {
      throw new ProjectError(
        `${declares}, which druckform uses itself. Choose another \`ref\`, e.g. the component's name.`,
      );
    }
    const kit = kits.find((ref) =>
      [...(kitTypes.get(ref.name) ?? [])].some((own) => withPrefix(ref.prefix, own) === type),
    );
    if (kit) {
      throw new ProjectClashError(
        `${declares}, as does the active kit '${kit.name}'. ${prefixHint(kit)}, or choose another \`ref\` for the project component.`,
      );
    }
  }
}
