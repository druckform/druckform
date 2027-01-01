import { constants as bufferConstants } from "node:buffer";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { type Codec, type EntryData, extractSync, Parser } from "tar";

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
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is refused
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) {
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

/**
 * The key two paths share when one file system may treat them as the same file: macOS and
 * Windows ignore case, and macOS ignores Unicode normalization.
 */
function fold(rel: string): string {
  return rel.normalize("NFC").toLowerCase();
}

function inBinFolder(rel: string): boolean {
  const parts = fold(rel).split("/");
  return parts.some((s, i) => s === "node_modules" && parts[i + 1] === ".bin");
}

/** The most a kit archive may grow when it is decompressed, as tar's own default. */
const MAX_DECOMPRESSION_RATIO = 1000;

const NOT_A_KIT_ARCHIVE = "expected a gzip-compressed tar (.tgz) or a plain tar";

/** Whether `data` starts with the magic of a zstd frame or of a zstd skippable frame. */
function looksLikeZstd(data: Uint8Array): boolean {
  if (data.length < 4) return false;
  const magic =
    (data[0] ?? 0) | ((data[1] ?? 0) << 8) | ((data[2] ?? 0) << 16) | ((data[3] ?? 0) << 24);
  const m = magic >>> 0;
  return m === 0xfd2fb528 || (m & 0xfffffff0) >>> 0 === 0x184d2a50;
}

/** Whether `data` starts with a ustar header (POSIX `ustar\0` or GNU `ustar  \0`). */
function startsWithUstar(data: Uint8Array): boolean {
  if (data.length < 512) return false;
  const magic = Buffer.from(data.subarray(257, 265)).toString("latin1");
  return magic === "ustar\u000000" || magic === "ustar  \u0000";
}

/**
 * The tar bytes of a kit archive: gzip is decompressed, a plain tar is read as it is, anything
 * else is refused. These exact bytes are checked and then unpacked, so both read one archive.
 */
function tarBytes(tgz: string): Uint8Array {
  const data = fs.readFileSync(tgz);
  let tar: Uint8Array = data;
  if (data[0] === 0x1f && data[1] === 0x8b) {
    try {
      tar = zlib.gunzipSync(data, {
        maxOutputLength: Math.min(
          Math.max(data.length, 1) * MAX_DECOMPRESSION_RATIO,
          bufferConstants.MAX_LENGTH,
        ),
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      throw new UnpackError(`${tgz} is not a readable kit archive: ${text}`);
    }
  }
  // A zstd frame can hide in the first tar header: tar's readers would decompress it.
  if (looksLikeZstd(tar) || !startsWithUstar(tar)) {
    throw new UnpackError(`${tgz} is not a kit archive: ${NOT_A_KIT_ARCHIVE}.`);
  }
  return tar;
}

/**
 * Hands the bytes to tar's reader as they are. Its readers detect gzip and zstd themselves and
 * try the codecs given first, so this one keeps them from reading other bytes than were checked.
 */
const AS_IS: Codec = {
  name: "as-is",
  headLength: 0,
  detect: () => true,
  decompress: () => new TransformStream<Uint8Array, Uint8Array>(),
  decompressSync: (data) => data,
};

/** Reads every entry of the archive without writing anything. */
function listEntries(tgz: string, tar: Uint8Array): { listed: Listed[]; ignored: string[] } {
  const listed: Listed[] = [];
  const ignored: string[] = [];
  try {
    const parser = new Parser({ strict: true });
    parser.push(tar);
    parser.end();
    for (let ev = parser.next(); ev !== undefined; ev = parser.next()) {
      if (ev.type !== "entry") continue;
      const entry: EntryData = ev.entry;
      // Entries of a type node-tar does not know are skipped by its readers; refuse them instead.
      if (entry.ignore) {
        ignored.push(entry.path);
        continue;
      }
      listed.push({ raw: entry.path, rel: "", type: entry.type, linkpath: entry.linkpath ?? "" });
    }
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    throw new UnpackError(`${tgz} is not a readable kit archive: ${text}`);
  }
  return { listed, ignored };
}

/** Every reason to refuse the archive, checked before any byte is written. */
function validate(tgz: string, tar: Uint8Array, npmLayout: boolean): void {
  const { listed, ignored } = listEntries(tgz, tar);
  if (ignored.length > 0) {
    throw new UnpackError(`${tgz}: the entry '${ignored[0]}' has a type a kit may not hold.`);
  }
  const seen = new Set<string>();
  const links = new Set<string>();
  const kept: Listed[] = [];
  for (const entry of listed) {
    const rel = relativePath(entry.raw, npmLayout);
    if (typeof rel !== "string") throw new UnpackError(`${tgz}: the entry ${rel.error}.`);
    if (seen.has(fold(rel))) {
      throw new UnpackError(`${tgz}: the entry '${entry.raw}' appears twice.`);
    }
    seen.add(fold(rel));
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
      links.add(fold(rel));
    }
    kept.push({ ...entry, rel });
  }
  for (const entry of kept) {
    const parts = fold(entry.rel).split("/");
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
  const tar = tarBytes(tgz);
  validate(tgz, tar, opts.npmLayout);
  let refused: string | undefined;
  try {
    extractChecked(tar, target, opts.npmLayout, (raw) => {
      refused ??= raw;
    });
  } catch (err) {
    emptyFolder(target);
    const text = err instanceof Error ? err.message : String(err);
    throw new UnpackError(`${tgz} could not be unpacked: ${text}`);
  }
  if (refused !== undefined) {
    emptyFolder(target);
    throw new UnpackError(`${tgz}: the entry '${refused}' changed between checking and unpacking.`);
  }
}

/** Removes everything inside `dir`, making it writable first; `dir` itself stays. */
function emptyFolder(dir: string): void {
  const writable = (p: string): void => {
    const st = fs.lstatSync(p);
    if (!st.isDirectory()) return;
    fs.chmodSync(p, 0o755);
    for (const name of fs.readdirSync(p)) writable(path.join(p, name));
  };
  writable(dir);
  for (const name of fs.readdirSync(dir)) {
    fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  }
}

function extractChecked(
  tar: Uint8Array,
  target: string,
  npmLayout: boolean,
  refuse: (raw: string) => void,
): void {
  const opts = { npmLayout };
  extractSync({
    input: tar,
    codecs: [AS_IS],
    cwd: target,
    strict: true,
    strip: opts.npmLayout ? 1 : 0,
    preserveOwner: false,
    filter: (raw: string, entry) => {
      // Defence in depth: the listing pass already refused all of this.
      const rel = relativePath(raw, opts.npmLayout);
      if (typeof rel !== "string") {
        refuse(raw);
        return false;
      }
      if (inBinFolder(rel)) return false;
      const e = entry as EntryData;
      if (!ACCEPTED.has(e.type)) {
        refuse(raw);
        return false;
      }
      if (e.type === "SymbolicLink" && !linkStaysInside(rel, e.linkpath ?? "")) {
        refuse(raw);
        return false;
      }
      return true;
    },
  });
}
