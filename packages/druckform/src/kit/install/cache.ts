import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { druckformHome } from "../../home.js";
import { unpackKit } from "./unpack.js";

const DIGEST_FILE = ".druckform-digest";
/** The exact origin the folder was stored for; part of the digest. */
const ORIGIN_FILE = ".druckform-origin";
const PART = /^[A-Za-z0-9~][A-Za-z0-9._~-]*$/;
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

/** `sha512-<base64>` of the file's bytes: the form npm reports as `integrity`. */
export function integrityOf(tgz: string): string {
  return `sha512-${crypto.createHash("sha512").update(fs.readFileSync(tgz)).digest("base64")}`;
}

/**
 * Where a kit version from `origin` is cached:
 * `<home>/kits/<name>/<version>-<first 12 hex of the sha512>-<first 32 hex of sha256(origin)>`.
 * The origin is part of the folder, so a kit stored for one origin is never loaded as one from
 * another (an approval is tied to the origin); `.druckform-origin` inside holds it exactly.
 */
export function cacheDir(name: string, version: string, integrity: string, origin: string): string {
  const parts = name.split("/");
  const plain = parts.length === 2 ? [parts[0]?.replace(/^@/, ""), parts[1]] : parts;
  const validScope = parts.length === 1 || (parts.length === 2 && name.startsWith("@"));
  if (!validScope || !plain.every((p) => p !== undefined && PART.test(p) && !/^\.+$/.test(p))) {
    throw new Error(`'${name}' is not a valid kit name.`);
  }
  if (!VERSION.test(version)) throw new Error(`'${version}' is not a valid kit version.`);
  if (!integrity.startsWith("sha512-")) {
    throw new Error(`Kit '${name}': expected a sha512 checksum, got '${integrity}'.`);
  }
  const hex = Buffer.from(integrity.slice("sha512-".length), "base64").toString("hex");
  if (hex.length < 12) throw new Error(`Kit '${name}': the sha512 checksum is too short.`);
  const from = crypto.createHash("sha256").update(origin, "utf8").digest("hex").slice(0, 32);
  return path.join(druckformHome(), "kits", ...parts, `${version}-${hex.slice(0, 12)}-${from}`);
}

/** Relative POSIX paths of every file and symlink below `dir`, sorted, without the digest file. */
function listTree(dir: string): { rel: string; kind: "f" | "l" }[] {
  const out: { rel: string; kind: "f" | "l" }[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const d of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel === "" ? d.name : `${rel}/${d.name}`;
      if (childRel === DIGEST_FILE) continue;
      const childAbs = path.join(abs, d.name);
      if (d.isDirectory()) walk(childAbs, childRel);
      else if (d.isFile()) out.push({ rel: childRel, kind: "f" });
      else if (d.isSymbolicLink()) out.push({ rel: childRel, kind: "l" });
      else throw new Error(`${childAbs} is neither a file, a folder nor a symlink.`);
    }
  };
  walk(dir, "");
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

/** Hex sha256 over path, type and content (bytes or link target) of every file and symlink. */
function digestOf(dir: string): string {
  const hash = crypto.createHash("sha256");
  const nul = Buffer.from([0]);
  for (const { rel, kind } of listTree(dir)) {
    const abs = path.join(dir, ...rel.split("/"));
    hash.update(rel, "utf8").update(nul).update(kind).update(nul);
    hash.update(kind === "f" ? fs.readFileSync(abs) : Buffer.from(fs.readlinkSync(abs), "utf8"));
    hash.update(nul);
  }
  return hash.digest("hex");
}

/**
 * The text of `.druckform-digest`: the hex digest on the first line, then `<size>\t<path>` for
 * every regular file, sorted by path. Paths never hold a tab or a line break (unpacking refuses
 * control characters).
 */
function digestText(dir: string): string {
  const sizes = listTree(dir)
    .filter((e) => e.kind === "f")
    .map((e) => `${fs.lstatSync(path.join(dir, ...e.rel.split("/"))).size}\t${e.rel}\n`);
  return `${digestOf(dir)}\n${sizes.join("")}`;
}

/** Whether `dir` was stored for exactly `origin`. Throws when the origin file is unreadable. */
function storedFor(dir: string, origin: string): boolean {
  return fs.readFileSync(path.join(dir, ORIGIN_FILE), "utf8") === origin;
}

/**
 * Whether a cached kit folder still holds exactly what was stored, for `origin`: re-hashes
 * every file (the origin file included). Used by `install`. Never throws.
 */
export function verifyCached(dir: string, origin: string): boolean {
  try {
    if (!fs.lstatSync(dir).isDirectory() || !storedFor(dir, origin)) return false;
    return fs.readFileSync(path.join(dir, DIGEST_FILE), "utf8") === digestText(dir);
  } catch {
    return false;
  }
}

/**
 * The cheap check for every render: the folder was stored for exactly `origin`, the digest
 * file is present and readable, and every file it lists exists with the recorded size. Only
 * stats files, so an edit that keeps a file's size, or an added file, is not noticed;
 * `verifyCached` notices both. Never throws.
 */
export function quickCheckCached(dir: string, origin: string): boolean {
  try {
    if (!fs.lstatSync(dir).isDirectory() || !storedFor(dir, origin)) return false;
    const lines = fs.readFileSync(path.join(dir, DIGEST_FILE), "utf8").split("\n");
    if (lines.pop() !== "" || !/^[0-9a-f]{64}$/.test(lines[0] ?? "")) return false;
    for (const line of lines.slice(1)) {
      const m = /^(\d+)\t(.+)$/.exec(line);
      if (!m?.[1] || !m[2]) return false;
      const st = fs.lstatSync(path.join(dir, ...m[2].split("/")));
      if (!st.isFile() || st.size !== Number(m[1])) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function setModes(p: string, writable: boolean): void {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    // A folder must be writable before its children change, and read-only only after.
    if (writable) fs.chmodSync(p, 0o755);
    for (const name of fs.readdirSync(p)) setModes(path.join(p, name), writable);
    if (!writable) fs.chmodSync(p, 0o555);
  } else {
    fs.chmodSync(p, writable ? 0o644 : 0o444);
  }
}

function exists(p: string): boolean {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function removeTree(p: string): void {
  if (!exists(p)) return;
  setModes(p, true);
  fs.rmSync(p, { recursive: true, force: true });
}

/**
 * Removes a folder `storeInCache` made in this run, when what it was stored for failed later.
 * Only folders below `<home>/kits/` are touched.
 */
export function removeFromCache(dir: string): void {
  const kits = path.join(druckformHome(), "kits") + path.sep;
  if (!path.resolve(dir).startsWith(kits)) return;
  removeTree(dir);
}

/**
 * Unpacks a kit archive from `origin` into the shared cache and returns the folder. The folder
 * gets an origin file and a digest file (covering the origin file) and is made read-only (files
 * 0o444, folders 0o555) before it is renamed into place. A folder already there that verifies for
 * `origin` is returned untouched; one that does not, or was stored for another origin, is replaced.
 */
export function storeInCache(
  tgz: string,
  name: string,
  version: string,
  integrity: string,
  npmLayout: boolean,
  origin: string,
): string {
  const target = cacheDir(name, version, integrity, origin);
  const actual = integrityOf(tgz);
  if (actual !== integrity) {
    throw new Error(`Kit '${name}': the checksum is ${actual}, expected ${integrity}.`);
  }
  if (verifyCached(target, origin)) return target;
  const parent = path.dirname(target);
  fs.mkdirSync(parent, { recursive: true });
  const temp = `${target}.tmp-${crypto.randomBytes(6).toString("hex")}`;
  fs.mkdirSync(temp);
  try {
    unpackKit(tgz, temp, { npmLayout });
    // Written before the digest, so the digest covers it; an archive's own copy is replaced.
    const originFile = path.join(temp, ORIGIN_FILE);
    fs.rmSync(originFile, { force: true });
    fs.writeFileSync(originFile, origin, { flag: "wx" });
    const digestFile = path.join(temp, DIGEST_FILE);
    fs.rmSync(digestFile, { force: true });
    fs.writeFileSync(digestFile, digestText(temp), { flag: "wx" });
    setModes(temp, false);
    if (exists(target)) {
      // A folder for another origin (or none) does not verify and is replaced.
      if (verifyCached(target, origin)) {
        removeTree(temp);
        return target;
      }
      removeTree(target);
    }
    fs.renameSync(temp, target);
  } catch (err) {
    removeTree(temp);
    throw err;
  }
  return target;
}
