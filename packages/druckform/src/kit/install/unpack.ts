import fs from "node:fs";
import path from "node:path";
import { x as extract, Parser, type ReadEntry } from "tar";

/** A kit archive holds an entry druckform refuses to unpack; the message names the entry. */
export class UnpackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnpackError";
  }
}

/** Entry types that may be unpacked. node-tar consumes pax and GNU long-name headers itself. */
const ACCEPTED = new Set(["File", "OldFile", "ContiguousFile", "Directory", "SymbolicLink"]);

interface Listed {
  raw: string;
  /** Relative POSIX path inside the target ("" for the root folder). */
  rel: string;
  type: string;
  linkpath: string;
}

function isAbsolute(p: string): boolean {
  return p.startsWith("/") || /^[A-Za-z]:/.test(p);
}

/**
 * Whether a symlink at `linkRel` (relative POSIX path inside the kit) pointing at `target` stays
 * inside the kit. The target is read from the link's folder; `..` may only lead the target, so a
 * climb can never pass through another link (`d -> .`, then `e -> d/../..`).
 */
export function linkStaysInside(linkRel: string, target: string): boolean {
  if (target === "" || target.includes("\0") || target.includes("\\") || isAbsolute(target)) {
    return false;
  }
  const parts = target.split("/").filter((s) => s !== "" && s !== ".");
  const firstDown = parts.findIndex((s) => s !== "..");
  if (firstDown !== -1 && parts.slice(firstDown).includes("..")) return false;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(linkRel), target));
  return resolved !== ".." && !resolved.startsWith("../");
}

/** The entry's path relative to the target, or an error text when the path itself is refused. */
function relativePath(raw: string, npmLayout: boolean): string | { error: string } {
  if (raw.includes("\0") || raw.includes("\\")) {
    return { error: `'${raw}' has a character a kit path may not hold` };
  }
  if (isAbsolute(raw)) return { error: `'${raw}' is an absolute path` };
  const parts = (raw.endsWith("/") ? raw.slice(0, -1) : raw).split("/");
  if (parts.includes("..")) return { error: `'${raw}' leads outside the kit` };
  if (parts.some((s) => s === "" || s === ".")) {
    return { error: `'${raw}' is not a plain relative path` };
  }
  if (!npmLayout) return parts.join("/");
  if (parts[0] !== "package") return { error: `'${raw}' lies outside 'package/'` };
  return parts.slice(1).join("/");
}

function inBinFolder(rel: string): boolean {
  const parts = rel.split("/");
  return parts.some((s, i) => s === "node_modules" && parts[i + 1] === ".bin");
}

/** Reads every entry of the archive without writing anything. */
function listEntries(tgz: string): { listed: Listed[]; ignored: string[] } {
  const listed: Listed[] = [];
  const ignored: string[] = [];
  const parser = new Parser({
    strict: true,
    onReadEntry: (entry: ReadEntry) => {
      listed.push({ raw: entry.path, rel: "", type: entry.type, linkpath: entry.linkpath ?? "" });
      entry.resume();
    },
  });
  // Entries of a type node-tar does not know are dropped without a warning; refuse them instead.
  parser.on("ignoredEntry", (entry: ReadEntry) => ignored.push(entry.path));
  let failure: unknown;
  parser.on("error", (err: unknown) => {
    failure ??= err;
  });
  parser.end(fs.readFileSync(tgz));
  if (failure !== undefined) {
    const text = failure instanceof Error ? failure.message : String(failure);
    throw new UnpackError(`${tgz} is not a readable kit archive: ${text}`);
  }
  return { listed, ignored };
}

/** Every reason to refuse the archive, checked before any byte is written. */
function validate(tgz: string, npmLayout: boolean): void {
  const { listed, ignored } = listEntries(tgz);
  if (ignored.length > 0) {
    throw new UnpackError(`${tgz}: the entry '${ignored[0]}' has a type a kit may not hold.`);
  }
  const seen = new Set<string>();
  const links = new Set<string>();
  const kept: Listed[] = [];
  for (const entry of listed) {
    const rel = relativePath(entry.raw, npmLayout);
    if (typeof rel !== "string") throw new UnpackError(`${tgz}: the entry ${rel.error}.`);
    if (seen.has(rel)) throw new UnpackError(`${tgz}: the entry '${entry.raw}' appears twice.`);
    seen.add(rel);
    if (inBinFolder(rel)) continue;
    if (!ACCEPTED.has(entry.type)) {
      throw new UnpackError(
        `${tgz}: the entry '${entry.raw}' is a ${entry.type}; a kit may hold only files, folders and symlinks.`,
      );
    }
    if (rel === "" && entry.type !== "Directory") {
      throw new UnpackError(`${tgz}: the entry '${entry.raw}' must be a folder.`);
    }
    if (entry.type === "SymbolicLink") {
      if (!linkStaysInside(rel, entry.linkpath)) {
        throw new UnpackError(
          `${tgz}: the symlink '${entry.raw}' points to '${entry.linkpath}', outside the kit.`,
        );
      }
      links.add(rel);
    }
    kept.push({ ...entry, rel });
  }
  for (const entry of kept) {
    const parts = entry.rel.split("/");
    for (let i = 1; i < parts.length; i++) {
      if (links.has(parts.slice(0, i).join("/"))) {
        throw new UnpackError(`${tgz}: the entry '${entry.raw}' lies behind a symlink.`);
      }
    }
  }
}

/**
 * Unpacks a kit archive into `target` (an existing, empty folder). With `npmLayout` every entry
 * must start with `package/`, which is stripped. All entries are checked first; nothing is
 * written unless all pass. `node_modules/.bin` is skipped. Throws `UnpackError` naming the entry.
 */
export function unpackKit(tgz: string, target: string, opts: { npmLayout: boolean }): void {
  validate(tgz, opts.npmLayout);
  let refused: string | undefined;
  extract({
    file: tgz,
    cwd: target,
    sync: true,
    strict: true,
    strip: opts.npmLayout ? 1 : 0,
    preserveOwner: false,
    filter: (raw: string, entry) => {
      // Defence in depth: the listing pass already refused all of this.
      const rel = relativePath(raw, opts.npmLayout);
      if (typeof rel !== "string") {
        refused ??= raw;
        return false;
      }
      if (inBinFolder(rel)) return false;
      const e = entry as ReadEntry;
      if (!ACCEPTED.has(e.type)) {
        refused ??= raw;
        return false;
      }
      if (e.type === "SymbolicLink" && !linkStaysInside(rel, e.linkpath ?? "")) {
        refused ??= raw;
        return false;
      }
      return true;
    },
  });
  if (refused !== undefined) {
    throw new UnpackError(`${tgz}: the entry '${refused}' changed between checking and unpacking.`);
  }
}
