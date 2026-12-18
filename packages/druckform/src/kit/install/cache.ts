import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { druckformHome } from "../../home.js";
import { unpackKit } from "./unpack.js";

const DIGEST_FILE = ".druckform-digest";
const PART = /^[A-Za-z0-9~][A-Za-z0-9._~-]*$/;
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

/** `sha512-<base64>` of the file's bytes: the form npm reports as `integrity`. */
export function integrityOf(tgz: string): string {
  return `sha512-${crypto.createHash("sha512").update(fs.readFileSync(tgz)).digest("base64")}`;
}

/** Where a kit version is cached: `<home>/kits/<name>/<version>-<first 12 hex of the sha512>`. */
export function cacheDir(name: string, version: string, integrity: string): string {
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
  return path.join(druckformHome(), "kits", ...parts, `${version}-${hex.slice(0, 12)}`);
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

/** Whether a cached kit folder still holds exactly what was stored. Never throws. */
export function verifyCached(dir: string): boolean {
  try {
    if (!fs.lstatSync(dir).isDirectory()) return false;
    const stored = fs.readFileSync(path.join(dir, DIGEST_FILE), "utf8").trim();
    return stored === digestOf(dir);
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
 * Unpacks a kit archive into the shared cache and returns the folder. The folder gets a digest
 * file and is made read-only (files 0o444, folders 0o555) before it is renamed into place. A
 * folder already there that verifies is returned untouched; one that does not is replaced.
 */
export function storeInCache(
  tgz: string,
  name: string,
  version: string,
  integrity: string,
  npmLayout: boolean,
): string {
  const target = cacheDir(name, version, integrity);
  const actual = integrityOf(tgz);
  if (actual !== integrity) {
    throw new Error(`Kit '${name}': the checksum is ${actual}, expected ${integrity}.`);
  }
  if (verifyCached(target)) return target;
  const parent = path.dirname(target);
  fs.mkdirSync(parent, { recursive: true });
  const temp = `${target}.tmp-${crypto.randomBytes(6).toString("hex")}`;
  fs.mkdirSync(temp);
  try {
    unpackKit(tgz, temp, { npmLayout });
    const digestFile = path.join(temp, DIGEST_FILE);
    fs.rmSync(digestFile, { force: true });
    fs.writeFileSync(digestFile, digestOf(temp), { flag: "wx" });
    setModes(temp, false);
    if (exists(target)) {
      if (verifyCached(target)) {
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
