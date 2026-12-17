import fs from "node:fs";
import path from "node:path";
import type { Project } from "../project/project.js";
import type { StyleConfig } from "../sdk/types.js";
import { mergeStyle } from "../style/merge.js";
import { loadStyle } from "../style/validate.js";

/** The folders that the theme files of each diagram language are looked up in. */
export interface DiagramThemeDirs {
  mermaid: string;
  plantuml: string;
}

/** The style from outside the template. */
export interface ExternalStyle {
  /** The project's style with `--style` merged on top; absent when neither is given. */
  style?: StyleConfig;
  /** `fallback` is for themes that the template's style names. */
  themeDirs: (fallback: string) => DiagramThemeDirs;
}

/** Like `loadStyle`, with the path in messages: the user has not typed it. */
function loadProjectStyle(project: Project, stylePath: string): StyleConfig {
  if (!fs.existsSync(stylePath)) {
    throw new Error(`${project.file}: the style file '${stylePath}' does not exist.`);
  }
  try {
    return loadStyle(stylePath);
  } catch (err) {
    throw new Error(`${stylePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function loadExternalStyle(
  stylePath: string | undefined,
  project: Project | undefined,
): ExternalStyle {
  const projectPath = project?.stylePath;
  const fromProject = project && projectPath ? loadProjectStyle(project, projectPath) : undefined;
  const fromOption = stylePath ? loadStyle(stylePath) : undefined;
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
