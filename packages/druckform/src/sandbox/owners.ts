/**
 * Who a component's code belongs to (spec "Owners"): bundled templates are trusted;
 * everything else belongs to a kit, the project, or the templates folder, and runs in that
 * owner's restricted process with that owner's permissions.
 */
import fs from "node:fs";
import path from "node:path";
import type { KitEntry } from "../kit/loader.js";
import type { Project } from "../project/project.js";
import { SandboxError } from "./process.js";

export type Owner =
  | { kind: "trusted" }
  | { kind: "kit"; kit: KitEntry; dir: string }
  | { kind: "project"; project: Project }
  | { kind: "user"; dir: string };

/** What the owners of a command's components are found from. */
export interface OwnerContext {
  /** Folders of bundled templates: their code is trusted. */
  bundledDirs: string[];
  project?: Project;
  /** An extra templates folder (`loadCatalog`'s test-only `userTemplatesDir`). */
  userTemplatesDir?: string;
  kits: KitEntry[];
  /**
   * The folder `readProject` and `writeProject` refer to for kits and the templates folder.
   * Default: the project's folder, else the current working directory.
   */
  projectDir?: string;
}

/** The real path of `p`, or `p` made absolute when it does not exist. */
export function realPath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** Whether `file` is `dir` or lies below it. Both are real paths. */
export function isInside(file: string, dir: string): boolean {
  const rel = path.relative(dir, file);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

/** The folders a component's source may lie in, for an owner that is not trusted. */
export function ownerFolders(owner: Exclude<Owner, { kind: "trusted" }>): string[] {
  switch (owner.kind) {
    case "kit":
      return [owner.dir];
    case "project":
      return [
        path.join(owner.project.dir, "components"),
        path.join(owner.project.dir, "templates"),
      ];
    case "user":
      return [owner.dir];
  }
}

/** What `ownerOf` needs of a component entry. */
export interface OwnedEntry {
  sourcePath: string;
  templateDir: string;
  /** Set for a kit's own component (and its aliases): the kit it comes from. */
  sourceKit?: { name: string };
}

/**
 * The owner of a component, found by the folder of the template (or project) that names it.
 * The project's `templates/` belong to the project. Otherwise a kit's folder belongs to the
 * kit, also when it is the project folder too: there, the project keeps its own components,
 * and an entry is the kit's when it comes from that kit (`sourceKit`).
 * A template outside every known folder counts as one of a templates folder, the folder it
 * lies in: its code runs restricted and without permissions.
 * @throws SandboxError when the source lies outside the owner's folder.
 */
export function ownerOf(entry: OwnedEntry, ctx: OwnerContext): Owner {
  const templateDir = realPath(entry.templateDir);
  if (ctx.bundledDirs.some((d) => isInside(templateDir, realPath(d)))) return { kind: "trusted" };
  const owner = untrustedOwner(templateDir, entry.sourceKit?.name, ctx);
  const sourcePath = realPath(entry.sourcePath);
  const folders = ownerFolders(owner);
  if (!folders.some((d) => isInside(sourcePath, realPath(d)))) {
    throw new SandboxError(
      `${entry.sourcePath} is outside ${folders.join(" and ")}; a component's source must lie in the folder of the template or project that names it.`,
    );
  }
  return owner;
}

function untrustedOwner(
  templateDir: string,
  sourceKit: string | undefined,
  ctx: OwnerContext,
): Exclude<Owner, { kind: "trusted" }> {
  const { project } = ctx;
  const projectDir = project && realPath(project.dir);
  if (project && projectDir !== undefined) {
    if (isInside(templateDir, realPath(path.join(projectDir, "templates")))) {
      return { kind: "project", project };
    }
  }
  for (const kit of ctx.kits) {
    if (!isInside(templateDir, realPath(kit.dir))) continue;
    // The project's own components, in a project folder inside (or equal to) the kit's.
    if (templateDir === projectDir && sourceKit !== kit.name) continue;
    return { kind: "kit", kit, dir: kit.dir };
  }
  if (project && templateDir === projectDir) return { kind: "project", project };
  if (ctx.userTemplatesDir !== undefined && isInside(templateDir, realPath(ctx.userTemplatesDir))) {
    return { kind: "user", dir: ctx.userTemplatesDir };
  }
  return { kind: "user", dir: path.dirname(templateDir) };
}
