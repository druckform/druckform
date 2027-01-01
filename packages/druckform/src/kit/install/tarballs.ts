import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { druckformHome } from "../../home.js";
import { integrityOf } from "./cache.js";

/**
 * Kept copies of every `.tgz` kit that was added or installed, so a kit keeps installing after
 * the file it came from is gone: `<home>/tarballs/<hex of the sha512 checksum>.tgz`.
 */
function tarballsDir(): string {
  return path.join(druckformHome(), "tarballs");
}

/** Where the copy of the `.tgz` with this `sha512-<base64>` checksum is kept. */
export function tarballPath(integrity: string): string {
  if (!integrity.startsWith("sha512-")) {
    throw new Error(`Expected a sha512 checksum, got '${integrity}'.`);
  }
  const hex = Buffer.from(integrity.slice("sha512-".length), "base64").toString("hex");
  return path.join(tarballsDir(), `${hex}.tgz`);
}

/** The kept copy for `integrity`, when it exists and still has that checksum. */
export function keptTarball(integrity: string): string | undefined {
  const file = tarballPath(integrity);
  try {
    return fs.statSync(file).isFile() && integrityOf(file) === integrity ? file : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Keeps a read-only copy of `file`, whose checksum must be `integrity`. Written to a temp file
 * and renamed into place, so a copy is never seen half-written. A matching copy is left alone;
 * one that no longer matches is replaced.
 */
export function keepTarball(file: string, integrity: string): void {
  const target = tarballPath(integrity);
  if (keptTarball(integrity) !== undefined) return;
  const actual = integrityOf(file);
  if (actual !== integrity) {
    throw new Error(`The checksum of ${file} is ${actual}, expected ${integrity}.`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp-${crypto.randomBytes(6).toString("hex")}`;
  try {
    fs.copyFileSync(file, temp);
    fs.chmodSync(temp, 0o444);
    fs.renameSync(temp, target);
  } catch (err) {
    fs.rmSync(temp, { force: true });
    throw err;
  }
}

/** The name of a kept copy; a copy still being written has a `.tmp-*` suffix and is left out. */
const KEPT_NAME = /^[0-9a-f]{128}\.tgz$/;

/** Every kept copy, sorted; none when there is no folder. Other files in the folder are left out. */
export function keptTarballs(): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(tarballsDir());
  } catch {
    return [];
  }
  return names
    .filter((name) => KEPT_NAME.test(name))
    .sort()
    .map((name) => path.join(tarballsDir(), name));
}
