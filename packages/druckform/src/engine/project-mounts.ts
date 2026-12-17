import path from "node:path";
import { findProjectFile, loadProject } from "../project/project.js";

/**
 * The folder of the project `startDir` belongs to, and the folder of its style file; [] without a
 * project. Never throws: with an invalid druckform.yaml the CLI in the container reports the error.
 */
export function projectMountDirs(startDir: string): string[] {
  const file = findProjectFile(startDir);
  if (file === undefined) return [];
  const dir = path.dirname(file);
  try {
    const { stylePath } = loadProject(file);
    return stylePath === undefined ? [dir] : [dir, path.dirname(stylePath)];
  } catch {
    return [dir];
  }
}
