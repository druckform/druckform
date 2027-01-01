import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function stat(file: string): fs.BigIntStats | undefined {
  try {
    return fs.statSync(file, { bigint: true });
  } catch {
    return undefined;
  }
}

/** Whether both paths lead to the same file, also through links or another spelling. */
export function isSameFile(a: string, b: string): boolean {
  if (path.resolve(a) === path.resolve(b)) return true;
  const [x, y] = [stat(a), stat(b)];
  return x !== undefined && y !== undefined && x.dev === y.dev && x.ino === y.ino;
}

/** Whether `file` names a folder: an existing one, or any path with a slash at the end. */
export function namesFolder(file: string): boolean {
  return file.endsWith("/") || file.endsWith(path.sep) || stat(file)?.isDirectory() === true;
}

/**
 * Puts the file that `write` creates in the place of `target`. Renamed into place, so a link
 * at `target` is replaced and the file behind it stays as it is.
 */
export function replaceFile(target: string, write: (temporary: string) => void): void {
  const temporary = path.join(path.dirname(target), `.druckform-tmp-${randomUUID()}`);
  try {
    write(temporary);
    fs.renameSync(temporary, target);
  } catch (err) {
    fs.rmSync(temporary, { force: true });
    throw err;
  }
}
