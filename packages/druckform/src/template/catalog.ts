import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type KitEntry, loadAllKits } from "../kit/loader.js";
import { findProjectFile, loadProject, type Project, projectFolder } from "../project/project.js";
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
 * `projectFrom`, those of the project around that folder (they win).
 */
export function loadCatalog(
  opts: { userTemplatesDir?: string; kitDirs?: string[]; projectFrom?: string } = {},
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
  for (const kit of kits.values()) {
    for (const [address, entry] of kit.templates) {
      const other = templates.get(address);
      if (other) {
        throw new Error(
          `Kit '${kit.name}' provides the template '${address}', but ${other.dir} already has that name. Rename one of them.`,
        );
      }
      templates.set(address, entry);
    }
  }
  return {
    templates,
    kits,
    ...(project ? { project } : {}),
    ...(userTemplatesDir ? { userTemplatesDir } : {}),
  };
}
