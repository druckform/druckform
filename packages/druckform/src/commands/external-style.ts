import fs from "node:fs";
import path from "node:path";
import type { DiagramThemeDirs } from "../diagram/types.js";
import type { Project } from "../project/project.js";
import type { StyleConfig } from "../sdk/types.js";
import { mergeStyle } from "../style/merge.js";
import { loadStyle } from "../style/validate.js";

/** A style file that is missing or invalid. */
export class StyleError extends Error {}

/** The style from outside the template. */
export interface ExternalStyle {
  /** The project's style with `--style` merged on top; absent when neither is given. */
  style?: StyleConfig;
  /** `fallback` is for themes that the template's style names. */
  themeDirs: (fallback: string) => DiagramThemeDirs;
}

function readStyle(stylePath: string, prefix = ""): StyleConfig {
  try {
    return loadStyle(stylePath);
  } catch (err) {
    throw new StyleError(`${prefix}${err instanceof Error ? err.message : String(err)}`);
  }
}

/** With the path in messages: the user has not typed it. */
function loadProjectStyle(project: Project, stylePath: string): StyleConfig {
  if (!fs.existsSync(stylePath)) {
    throw new StyleError(`${project.file}: the style file '${stylePath}' does not exist.`);
  }
  return readStyle(stylePath, `${stylePath}: `);
}

export function loadExternalStyle(
  stylePath: string | undefined,
  project: Project | undefined,
): ExternalStyle {
  const projectPath = project?.stylePath;
  const fromProject = project && projectPath ? loadProjectStyle(project, projectPath) : undefined;
  const fromOption = stylePath ? readStyle(stylePath) : undefined;
  const style =
    fromProject && fromOption ? mergeStyle(fromProject, fromOption) : (fromOption ?? fromProject);

  // Theme files are relative to the style that names them.
  const themeDir = (key: keyof DiagramThemeDirs, fallback: string): string => {
    if (stylePath && fromOption?.diagrams?.[key]) return path.dirname(stylePath);
    if (projectPath && fromProject?.diagrams?.[key]) return path.dirname(projectPath);
    return stylePath ? path.dirname(stylePath) : fallback;
  };
  return {
    ...(style ? { style } : {}),
    themeDirs: (fallback) => ({
      mermaid: themeDir("mermaid", fallback),
      plantuml: themeDir("plantuml", fallback),
    }),
  };
}
