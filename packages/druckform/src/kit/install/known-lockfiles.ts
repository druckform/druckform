import fs from "node:fs";
import path from "node:path";
import { dump } from "js-yaml";
import { druckformHome } from "../../home.js";
import { loadYaml } from "../../parse/yaml.js";

/** `<home>/lockfiles.yaml`: the lockfiles `add`, `install` and `update` wrote, for `prune`. */
export function knownLockfilesFile(): string {
  return path.join(druckformHome(), "lockfiles.yaml");
}

/** The recorded paths; an unreadable or malformed record counts as empty. */
function readRecord(): string[] {
  let raw: unknown;
  try {
    raw = loadYaml(fs.readFileSync(knownLockfilesFile(), "utf8"));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((p): p is string => typeof p === "string" && path.isAbsolute(p)))];
}

function writeRecord(paths: string[]): void {
  fs.mkdirSync(druckformHome(), { recursive: true });
  fs.writeFileSync(knownLockfilesFile(), paths.length === 0 ? "[]\n" : dump(paths), "utf8");
}

/** Records the absolute path of a lockfile a command wrote. */
export function recordLockfile(lockFile: string): void {
  const abs = path.resolve(lockFile);
  const paths = readRecord();
  if (paths.includes(abs)) return;
  writeRecord([...paths, abs]);
}

/**
 * The recorded lockfiles that still exist, plus `<home>/kits.lock` when it exists. Recorded
 * paths that are gone are `dropped` and taken out of the record.
 */
export function knownLockfiles(): { existing: string[]; dropped: string[] } {
  const recorded = readRecord();
  const existing = recorded.filter((p) => fs.existsSync(p));
  const dropped = recorded.filter((p) => !existing.includes(p));
  if (dropped.length > 0) writeRecord(existing);
  const userLock = path.join(druckformHome(), "kits.lock");
  if (fs.existsSync(userLock) && !existing.includes(userLock)) existing.push(userLock);
  return { existing, dropped };
}
