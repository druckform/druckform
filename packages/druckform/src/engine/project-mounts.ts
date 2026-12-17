import fs from "node:fs";
import path from "node:path";
import { findProjectFile, loadProject } from "../project/project.js";

/**
 * The folder of the project `startDir` belongs to, and the folder of its style file if it
 * exists; [] without a project. Never throws: with an invalid druckform.yaml the CLI in the
 * container reports the error.
 */
export function projectMountDirs(startDir: string): string[] {
  const file = findProjectFile(startDir);
  if (file === undefined) return [];
  const dir = path.dirname(file);
  try {
    const { stylePath } = loadProject(file);
    if (stylePath === undefined) return [dir];
    const styleDir = path.dirname(stylePath);
    // Docker would create a missing folder to mount it.
    const exists = fs.statSync(styleDir, { throwIfNoEntry: false })?.isDirectory();
    return exists ? [dir, styleDir] : [dir];
  } catch {
    return [dir];
  }
}
