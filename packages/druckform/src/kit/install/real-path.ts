import fs from "node:fs";
import path from "node:path";

/**
 * The real path of `p`, also when it no longer exists: the nearest existing ancestor is resolved
 * with realpath and the remaining segments are appended. A `.tgz` that is gone then still
 * compares equal to the real path the lockfile recorded, even through a symlinked folder.
 */
export function realPathOf(p: string): string {
  const abs = path.resolve(p);
  const rest: string[] = [];
  let current = abs;
  for (;;) {
    try {
      return path.join(fs.realpathSync(current), ...rest);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return abs;
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
}
