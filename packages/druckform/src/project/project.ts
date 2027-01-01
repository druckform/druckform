import fs from "node:fs";
import path from "node:path";
import { type KitDeclaration, parseKitDeclarations } from "../kit/install/sources.js";
import { loadYaml, YAMLException } from "../parse/yaml.js";
import { NO_PERMISSIONS, type Permissions, parsePermissions } from "../sandbox/permissions.js";

/** The folder of a `druckform.yaml`: settings shared by the documents below it. */
export interface Project {
  /** Absolute folder of druckform.yaml. */
  dir: string;
  /** Absolute path of druckform.yaml. */
  file: string;
  template?: string;
  /** Absolute. */
  stylePath?: string;
  /** What the project's own code components may do; none when absent. */
  permissions: Permissions;
  /** Kits the project's documents may use; empty when absent. */
  kits: KitDeclaration[];
}

/** A problem in druckform.yaml or the project's components, for the project's author to fix. */
export class ProjectError extends Error {}

const FILE_NAME = "druckform.yaml";
const KEYS = ["template", "style", "permissions", "kits"];

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** The nearest druckform.yaml in `startDir` or above; a folder of that name does not count. */
export function findProjectFile(startDir: string): string | undefined {
  let dir = path.resolve(startDir);
  for (;;) {
    const file = path.join(dir, FILE_NAME);
    if (isFile(file)) return file;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** Reads druckform.yaml. Whether the style file exists is for the caller to check. */
export function loadProject(file: string): Project {
  let raw: unknown;
  try {
    raw = loadYaml(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err instanceof YAMLException) {
      throw new ProjectError(`${file} is not valid YAML: ${err.reason}`);
    }
    throw new ProjectError(
      `${file} cannot be read: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (raw !== undefined && raw !== null && (typeof raw !== "object" || Array.isArray(raw))) {
    throw new ProjectError(`${file} must contain keys such as \`template: report\`.`);
  }
  const map = (raw ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(map)) {
    if (KEYS.includes(key)) continue;
    const list = KEYS.map((k) => `'${k}'`).join(", ");
    throw new ProjectError(`${file}: unknown key '${key}'. Allowed: ${list}.`);
  }
  const { template, style } = map;
  if (template !== undefined && template !== null && typeof template !== "string") {
    throw new ProjectError(`${file}: 'template' must be the name of a template.`);
  }
  if (style !== undefined && style !== null && typeof style !== "string") {
    throw new ProjectError(`${file}: 'style' must be the path of a style file.`);
  }
  let permissions: Permissions = NO_PERMISSIONS;
  try {
    permissions = parsePermissions(map.permissions, file);
  } catch (err) {
    throw new ProjectError(err instanceof Error ? err.message : String(err));
  }
  let kits: KitDeclaration[] = [];
  try {
    kits = parseKitDeclarations(map.kits, file);
  } catch (err) {
    throw new ProjectError(err instanceof Error ? err.message : String(err));
  }
  const dir = path.dirname(file);
  return {
    dir,
    file,
    permissions,
    kits,
    ...(typeof template === "string" ? { template } : {}),
    ...(typeof style === "string" ? { stylePath: path.resolve(dir, style) } : {}),
  };
}

/** The path of a project's folder, which need not exist; a file in its place is an error. */
export function projectFolder(project: Project, name: "templates" | "components"): string {
  const dir = path.join(project.dir, name);
  if (isFile(dir)) throw new ProjectError(`${dir} is a file, but must be a folder.`);
  return dir;
}
