import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installedKits } from "../kit/install/installed.js";
import { type KitEntry, loadAllKits } from "../kit/loader.js";
import { findProjectFile, loadProject, type Project, projectFolder } from "../project/project.js";
import { isInside, realPath } from "../sandbox/owners.js";
import { discoverComponents } from "./discover.js";
import { loadAllTemplates, loadTemplateEntry, type TemplateEntry } from "./loader.js";

/** Everything a document can name: templates (kit templates included) and kits. */
export interface Catalog {
  templates: Map<string, TemplateEntry>;
  kits: Map<string, KitEntry>;
  /** The project of the document being rendered, when there is one. */
  project?: Project;
  /** The user's templates folder (`DRUCKFORM_TEMPLATES_DIR`), when one is set. */
  userTemplatesDir?: string;
  /** With `noteMissingUserKits`: the user-wide kits the project uses that are not installed. */
  notes?: string[];
}

// Source and tests run from src/template/, the bundled CLI from dist/.
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIR = fs.existsSync(path.resolve(MODULE_DIR, "../../templates/base"))
  ? path.resolve(MODULE_DIR, "../..")
  : path.resolve(MODULE_DIR, "..");

export const BUNDLED_TEMPLATES_DIR = path.join(PACKAGE_DIR, "templates");
export const BUNDLED_KITS_DIR = path.join(PACKAGE_DIR, "kits");

/** Whether `base` has a component of this name, aliases included. */
export function isBaseComponent(name: string): boolean {
  const base = loadTemplateEntry(path.join(BUNDLED_TEMPLATES_DIR, "base"), "bundled");
  if (!base) return false;
  return Object.hasOwn(base.config.components ?? {}, name) || discoverComponents(base).has(name);
}

/**
 * Loads the bundled templates and kits, plus the user's templates and, with
 * `projectFrom`, those of the project around that folder (they win). Adds the kits the
 * project lists (or the user-wide list outside a project) from the cache; an installed kit
 * replaces a bundled one of the same name. With `noteMissingUserKits`, a user-wide kit the
 * project uses that is not installed is left out and named in `notes` instead of stopping.
 */
export function loadCatalog(
  opts: {
    userTemplatesDir?: string;
    kitDirs?: string[];
    projectFrom?: string;
    noteMissingUserKits?: boolean;
  } = {},
): Catalog {
  const projectFile =
    opts.projectFrom === undefined ? undefined : findProjectFile(opts.projectFrom);
  const project = projectFile === undefined ? undefined : loadProject(projectFile);
  const userTemplatesDir = opts.userTemplatesDir ?? process.env.DRUCKFORM_TEMPLATES_DIR;
  const templates = loadAllTemplates(
    BUNDLED_TEMPLATES_DIR,
    userTemplatesDir,
    project && projectFolder(project, "templates"),
  );
  const kits = loadAllKits(opts.kitDirs ?? [BUNDLED_KITS_DIR]);
  const installed = installedKits(project, {
    noteMissingUserKits: opts.noteMissingUserKits === true,
  });
  for (const kit of installed.kits) {
    // Code below druckform's own folders would be trusted.
    if (
      [BUNDLED_KITS_DIR, BUNDLED_TEMPLATES_DIR].some((d) =>
        isInside(realPath(kit.dir), realPath(d)),
      )
    ) {
      throw new Error(
        `Kit '${kit.name}' is installed in ${kit.dir}, inside druckform's own folder. Install it elsewhere.`,
      );
    }
    if (kits.has(kit.name)) {
      kit.warnings = [
        ...(kit.warnings ?? []),
        `The installed kit '${kit.name}' replaces the kit bundled with druckform.`,
      ];
    }
    // Replacing keeps the bundled kit's position; its templates go with it.
    kits.set(kit.name, kit);
  }
  for (const kit of kits.values()) {
    const alias = kit.install?.alias;
    for (const [address, entry] of kit.templates) {
      // The kit list's alias names the kit's templates too: `<alias>`, `<alias>/<folder>`.
      const addresses = [address];
      if (alias !== undefined) addresses.push(alias + address.slice(kit.name.length));
      for (const name of addresses) {
        const other = templates.get(name);
        if (other) {
          throw new Error(
            `Kit '${kit.name}' provides the template '${name}', but ${other.dir} already has that name. Rename one of them.`,
          );
        }
        templates.set(name, entry);
      }
    }
  }
  return {
    templates,
    kits,
    ...(project ? { project } : {}),
    ...(userTemplatesDir ? { userTemplatesDir } : {}),
    ...(installed.notes.length > 0 ? { notes: installed.notes } : {}),
  };
}
