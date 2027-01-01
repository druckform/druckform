import path from "node:path";
import type { ComponentDef } from "../sdk/types.js";
import { loadDeclarativeComponent } from "./declarative.js";
import { loadTypeScriptComponent } from "./typescript.js";

/** Whether a component file is YAML or code, by its extension. */
export function componentKind(sourcePath: string): "declarative" | "code" {
  const ext = path.extname(sourcePath).toLowerCase();
  if (ext === ".yaml" || ext === ".yml") return "declarative";
  if (ext === ".ts" || ext === ".js" || ext === ".mjs") return "code";
  throw new Error(`Unknown component file extension: ${ext} (${sourcePath})`);
}

/** Loads a component in this process: only for bundled code and YAML (see `Sandbox`). */
export async function loadComponent(
  sourcePath: string,
  _templateDir: string,
): Promise<ComponentDef> {
  return componentKind(sourcePath) === "declarative"
    ? loadDeclarativeComponent(sourcePath)
    : loadTypeScriptComponent(sourcePath);
}
