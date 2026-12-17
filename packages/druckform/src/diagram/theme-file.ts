import fs from "node:fs";
import { resolveAssetPath } from "../sdk/asset-path.js";

/** A theme file named by a style that is missing or cannot be used. */
export class ThemeFileError extends Error {}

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
    throw new ThemeFileError(`${key}: ${(err as Error).message}`);
  }
  try {
    return { file, text: fs.readFileSync(file, "utf8") };
  } catch (err) {
    const { code, message } = err as NodeJS.ErrnoException;
    const problem = code === "ENOENT" ? "does not exist." : `cannot be read: ${message}`;
    throw new ThemeFileError(`${key}: the theme file '${file}' ${problem}`);
  }
}

export function invalidThemeFile(file: string, key: string, reason: string): ThemeFileError {
  return new ThemeFileError(`${key}: the theme file '${file}' is not valid: ${reason}`);
}
