/**
 * Who a component's code belongs to (spec "Owners"): bundled templates and kits are trusted;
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
  /** Folders of bundled templates and kits: their code is trusted. */
  bundledDirs: string[];
  project?: Project;
  /** `DRUCKFORM_TEMPLATES_DIR`. */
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

/**
 * The owner of a component, found by the folder of the template (or project) that names it.
 * A template outside every known folder counts as one of a templates folder, the folder it
 * lies in: its code runs restricted and without permissions.
 * @throws SandboxError when the source lies outside the owner's folder.
 */
export function ownerOf(
  entry: { sourcePath: string; templateDir: string },
  ctx: OwnerContext,
): Owner {
  const templateDir = realPath(entry.templateDir);
  if (ctx.bundledDirs.some((d) => isInside(templateDir, realPath(d)))) return { kind: "trusted" };
  const owner = untrustedOwner(templateDir, ctx);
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
  ctx: OwnerContext,
): Exclude<Owner, { kind: "trusted" }> {
  const { project } = ctx;
  if (project) {
    const dir = realPath(project.dir);
    if (templateDir === dir || isInside(templateDir, realPath(path.join(dir, "templates")))) {
      return { kind: "project", project };
    }
  }
  for (const kit of ctx.kits) {
    if (isInside(templateDir, realPath(kit.dir))) return { kind: "kit", kit, dir: kit.dir };
  }
  if (ctx.userTemplatesDir !== undefined && isInside(templateDir, realPath(ctx.userTemplatesDir))) {
    return { kind: "user", dir: ctx.userTemplatesDir };
  }
  return { kind: "user", dir: path.dirname(templateDir) };
}
