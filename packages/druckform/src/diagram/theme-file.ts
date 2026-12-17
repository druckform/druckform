import fs from "node:fs";
import { resolveAssetPath } from "../sdk/asset-path.js";
import { DiagramError } from "./diagram-error.js";

/** Reads the theme file `ref` of the style in `dir`; `key` is the style key that names it. */
export function readThemeFile(
  dir: string,
  ref: string,
  key: string,
): { file: string; text: string } {
  let file: string;
  try {
    file = resolveAssetPath(dir, ref);
  } catch (err) {
    throw new DiagramError("style", `${key}: ${(err as Error).message}`);
  }
  try {
    return { file, text: fs.readFileSync(file, "utf8") };
  } catch (err) {
    const { code, message } = err as NodeJS.ErrnoException;
    const problem = code === "ENOENT" ? "does not exist." : `cannot be read: ${message}`;
    throw new DiagramError("style", `${key}: the theme file '${file}' ${problem}`);
  }
}
