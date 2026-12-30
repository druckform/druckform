import fs from "node:fs";
import path from "node:path";
import { dump } from "js-yaml";
import { druckformHome } from "../../home.js";
import { loadYaml } from "../../parse/yaml.js";

/** `<home>/lockfiles.yaml`: the lockfiles `add`, `install` and `update` wrote, for `prune`. */
export function knownLockfilesFile(): string {
  return path.join(druckformHome(), "lockfiles.yaml");
}

/** A file prune relies on exists but cannot be read; prune must not guess what it holds. */
export class UnreadableFile extends Error {
  constructor(
    readonly file: string,
    reason: string,
  ) {
    super(`${file} could not be read: ${reason}`);
    this.name = "UnreadableFile";
  }
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Whether `file` exists. Only ENOENT means it does not; any other error is UnreadableFile. */
function exists(file: string): boolean {
  try {
    fs.statSync(file);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new UnreadableFile(file, reasonOf(err));
  }
}

/**
 * The recorded paths; none when there is no record. A record that cannot be read or parsed
 * throws UnreadableFile.
 */
function readRecord(): string[] {
  const file = knownLockfilesFile();
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new UnreadableFile(file, reasonOf(err));
  }
  let raw: unknown;
  try {
    raw = loadYaml(text);
  } catch (err) {
    throw new UnreadableFile(file, reasonOf(err));
  }
  if (!Array.isArray(raw)) throw new UnreadableFile(file, "it is not a list of paths");
  return [...new Set(raw.filter((p): p is string => typeof p === "string" && path.isAbsolute(p)))];
}

function writeRecord(paths: string[]): void {
  fs.mkdirSync(druckformHome(), { recursive: true });
  fs.writeFileSync(knownLockfilesFile(), paths.length === 0 ? "[]\n" : dump(paths), "utf8");
}

/**
 * Records the absolute path of a lockfile a command wrote. Throws UnreadableFile, leaving the
 * record as it is, when the record cannot be read.
 */
export function recordLockfile(lockFile: string): void {
  const abs = path.resolve(lockFile);
  const paths = readRecord();
  if (paths.includes(abs)) return;
  writeRecord([...paths, abs]);
}

/**
 * The recorded lockfiles that still exist, plus `<home>/kits.lock` when it exists. Recorded
 * paths that are gone are `dropped` and taken out of the record. Throws UnreadableFile, before
 * changing the record, when the record or a lockfile cannot be reached.
 */
export function knownLockfiles(): { existing: string[]; dropped: string[] } {
  const recorded = readRecord();
  const existing = recorded.filter((p) => exists(p));
  const dropped = recorded.filter((p) => !existing.includes(p));
  const userLock = path.join(druckformHome(), "kits.lock");
  const userLockThere = exists(userLock);
  if (dropped.length > 0) writeRecord(existing);
  if (userLockThere && !existing.includes(userLock)) existing.push(userLock);
  return { existing, dropped };
}
