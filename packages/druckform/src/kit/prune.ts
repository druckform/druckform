import fs from "node:fs";
import path from "node:path";
import { druckformHome } from "../home.js";
import { cacheDir, removeFromCache } from "./install/cache.js";
import { lockedOrigin } from "./install/installed.js";
import { knownLockfiles, UnreadableFile } from "./install/known-lockfiles.js";
import { type LockedKit, readLockfile } from "./install/lockfile.js";
import type { KitDeclaration, KitSource } from "./install/sources.js";
import { keptTarballs, tarballPath } from "./install/tarballs.js";
import {
  baseImage,
  baseImageId,
  latexImageName,
  type ProcRunner,
  packageSet,
  realRunner,
  succeeded,
} from "./latex-image.js";
import { type KitEntry, loadKitFolder } from "./loader.js";

export interface PruneResult {
  /** The cache folders removed (with `dryRun`: that would be removed). */
  removedDirs: string[];
  /** The kept `.tgz` copies removed (with `dryRun`: that would be removed). */
  removedTarballs: string[];
  /** The Docker images removed (with `dryRun`: that would be removed). */
  removedImages: string[];
  /** The size Docker reports for each image in `removedImages`. */
  imageSizes: Record<string, string>;
  /** What the user should know besides: dropped lockfiles, images Docker would not remove. */
  notes: string[];
}

const LATEX_REPO = "druckform-latex";
const PROBE_REPO = "druckform-latex-probe";
const BASE_LABEL = "org.druckform.base";

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The source a lockfile entry was written for; undefined for a `user` reference. */
function sourceOf(entry: LockedKit): KitSource | undefined {
  const { resolved } = entry;
  if (resolved === "user") return undefined;
  if (resolved.startsWith("git+")) {
    const hash = resolved.lastIndexOf("#");
    const url = resolved.slice("git+".length, hash === -1 ? undefined : hash);
    return { kind: "git", url, ref: entry.ref ?? resolved.slice(hash + 1) };
  }
  if (resolved.startsWith("file:")) {
    // Only an archive is locked with a checksum; a folder kit is used in place.
    return { kind: entry.integrity === undefined ? "folder" : "tgz", path: "" };
  }
  return { kind: "npm", range: "*" };
}

/** The folder a lockfile entry's kit is loaded from, and whether it is a cache folder. */
function kitFolder(
  entry: LockedKit,
  lockDir: string,
): { dir: string; cached: boolean } | undefined {
  const source = sourceOf(entry);
  if (source === undefined) return undefined;
  if (source.kind === "folder") {
    return { dir: path.resolve(lockDir, entry.resolved.slice("file:".length)), cached: false };
  }
  if (entry.version === undefined || entry.integrity === undefined) return undefined;
  const decl: KitDeclaration = { name: entry.name, source, spec: entry.resolved };
  const origin = lockedOrigin(decl, entry, lockDir);
  return { dir: cacheDir(entry.name, entry.version, entry.integrity, origin), cached: true };
}

function loadIfThere(dir: string): KitEntry | undefined {
  try {
    return loadKitFolder(dir);
  } catch {
    // A kit that does not load stops every render that lists it; no image is needed for it.
    return undefined;
  }
}

interface Wanted {
  /** Cache folders a known lockfile refers to. */
  dirs: Set<string>;
  /** The checksums known lockfiles name; their kept `.tgz` copies stay. */
  integrities: Set<string>;
  /** The LaTeX package set of each known lockfile that has one. */
  sets: string[][];
}

/**
 * What the known lockfiles need. Reads every one first; throws naming the first that cannot
 * be read, so nothing is removed on a partial picture.
 */
function wanted(lockfiles: string[]): Wanted {
  const home = druckformHome();
  const userLock = path.join(home, "kits.lock");
  const read = lockfiles.map((file) => {
    try {
      const kits = readLockfile(file);
      const lockDir = path.dirname(file);
      // Computed now, so an entry that names no valid cache folder stops prune here too.
      const folders = new Map([...kits].map(([name, e]) => [name, kitFolder(e, lockDir)]));
      return { file, kits, folders };
    } catch (err) {
      throw new Error(`Nothing was pruned, because ${file} could not be read: ${message(err)}`);
    }
  });
  const userFolders = read.find((r) => r.file === userLock)?.folders ?? new Map();
  const dirs = new Set<string>();
  const integrities = new Set<string>();
  const sets: string[][] = [];
  for (const { kits, folders } of read) {
    const loaded: KitEntry[] = [];
    for (const [name, entry] of kits) {
      if (entry.integrity !== undefined) integrities.add(entry.integrity);
      const folder = entry.resolved === "user" ? userFolders.get(name) : folders.get(name);
      if (folder === undefined) continue;
      if (folder.cached) dirs.add(folder.dir);
      const kit = fs.existsSync(folder.dir) ? loadIfThere(folder.dir) : undefined;
      if (kit !== undefined) loaded.push(kit);
    }
    // The same set `kit install` prepares and a render looks for: every kit the list holds.
    const set = packageSet(loaded);
    if (set.length > 0) sets.push(set);
  }
  return { dirs, integrities, sets };
}

function subfolders(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(dir, d.name));
  } catch {
    return [];
  }
}

/** Every version folder in the cache: `<home>/kits/<name>/<x>` and `<home>/kits/@scope/<name>/<x>`. */
function cacheFolders(): string[] {
  const out: string[] = [];
  for (const top of subfolders(path.join(druckformHome(), "kits"))) {
    const names = path.basename(top).startsWith("@") ? subfolders(top) : [top];
    for (const name of names) out.push(...subfolders(name));
  }
  return out.sort();
}

/** Removes the name and scope folders a removal left empty, up to `<home>/kits`. */
function removeEmptyParents(dir: string): void {
  const kits = path.join(druckformHome(), "kits");
  for (let d = path.dirname(dir); d.startsWith(kits + path.sep); d = path.dirname(d)) {
    try {
      fs.rmdirSync(d);
    } catch {
      return;
    }
  }
}

interface Image {
  name: string;
  size: string;
}

/** The images `docker image ls` lists with `filter`; undefined when Docker does not answer. */
function listImages(run: ProcRunner, filter: string, repo: string): Image[] | undefined {
  const r = run("docker", [
    "image",
    "ls",
    "--filter",
    filter,
    "--format",
    "{{.Repository}}\t{{.Tag}}\t{{.Size}}",
  ]);
  if (!succeeded(r)) return undefined;
  const images: Image[] = [];
  for (const line of r.stdout.split("\n")) {
    const [repository, tag, size] = line.trim().split("\t");
    if (repository !== repo || tag === undefined || tag === "<none>") continue;
    images.push({ name: `${repository}:${tag}`, size: size ?? "" });
  }
  return images;
}

function baseLabel(run: ProcRunner, image: string): string | undefined {
  const r = run("docker", [
    "image",
    "inspect",
    "--format",
    `{{index .Config.Labels "${BASE_LABEL}"}}`,
    image,
  ]);
  return succeeded(r) ? r.stdout.trim() : undefined;
}

/**
 * The derived images no known lockfile's package set needs on the current base, those built
 * on another base, and leftover probe images. Without the base image on the machine, only
 * those built on another base (and probes). None when Docker does not answer.
 */
function staleImages(run: ProcRunner, sets: string[][]): Image[] {
  const derived = listImages(run, `label=${BASE_LABEL}`, LATEX_REPO);
  if (derived === undefined) return [];
  const base = baseImage(process.env);
  const baseId = baseImageId(run, base);
  const names =
    baseId === undefined ? undefined : new Set(sets.map((s) => latexImageName(baseId, s)));
  const stale = derived.filter((image) => {
    const label = baseLabel(run, image.name);
    // An image whose label cannot be read is left alone.
    if (label === undefined) return false;
    return label !== base || (names !== undefined && !names.has(image.name));
  });
  const probes = listImages(run, `reference=${PROBE_REPO}`, PROBE_REPO) ?? [];
  return [...stale, ...probes];
}

/**
 * `druck kit prune`: removes the cache folders no known lockfile refers to, the kept `.tgz`
 * copies whose checksum none of them names, and the derived LaTeX images none of them needs.
 * With `dryRun`, removes nothing and reports what it would. Folder kits and the user's own
 * `.tgz` files are never touched. Throws, before removing anything, when the
 * record of lockfiles or a known lockfile cannot be read.
 */
export function kitPrune(opts: { dryRun: boolean; run?: ProcRunner }): PruneResult {
  const run = opts.run ?? realRunner;
  let known: ReturnType<typeof knownLockfiles>;
  try {
    known = knownLockfiles();
  } catch (err) {
    if (err instanceof UnreadableFile) {
      throw new Error(`Nothing was pruned, because ${err.file} could not be read.`);
    }
    throw err;
  }
  const { existing, dropped } = known;
  const need = wanted(existing);
  const notes = dropped.map((f) => `${f} no longer exists and was taken off the record.`);
  const dirs = cacheFolders().filter((d) => !need.dirs.has(d));
  const named = new Set(
    [...need.integrities].filter((i) => i.startsWith("sha512-")).map((i) => tarballPath(i)),
  );
  const tarballs = keptTarballs().filter((f) => !named.has(f));
  const images = staleImages(run, need.sets);

  const removedDirs: string[] = [];
  for (const dir of dirs) {
    if (!opts.dryRun) {
      removeFromCache(dir);
      removeEmptyParents(dir);
    }
    removedDirs.push(dir);
  }
  const removedTarballs: string[] = [];
  for (const file of tarballs) {
    if (!opts.dryRun) fs.rmSync(file, { force: true });
    removedTarballs.push(file);
  }
  const removedImages: string[] = [];
  const imageSizes: Record<string, string> = {};
  for (const image of images) {
    if (!opts.dryRun) {
      const r = run("docker", ["image", "rm", image.name]);
      if (!succeeded(r)) {
        const reason = r.stderr.trim().split("\n")[0] || r.error?.message || "unknown error";
        notes.push(`Could not remove ${image.name}: ${reason}`);
        continue;
      }
    }
    removedImages.push(image.name);
    imageSizes[image.name] = image.size;
  }
  return { removedDirs, removedTarballs, removedImages, imageSizes, notes };
}

/** `druck kit prune [--dry-run]`: prints what was (or would be) removed; returns the exit code. */
export function kitPruneCommand(opts: {
  dryRun: boolean;
  /** TEST ONLY: runs `docker`. Never set from the command line. */
  run?: ProcRunner;
}): number {
  let result: PruneResult;
  try {
    result = kitPrune(opts);
  } catch (err) {
    console.error(message(err));
    return 1;
  }
  const verb = opts.dryRun ? "Would remove" : "Removed";
  for (const dir of result.removedDirs) console.log(`${verb} ${dir}`);
  for (const file of result.removedTarballs) console.log(`${verb} ${file}`);
  for (const image of result.removedImages) {
    const size = result.imageSizes[image];
    console.log(`${verb} image ${image}${size ? ` (${size})` : ""}`);
  }
  for (const note of result.notes) console.error(note);
  const nothing = [result.removedDirs, result.removedTarballs, result.removedImages];
  if (nothing.every((list) => list.length === 0)) {
    console.log("Nothing to prune.");
  }
  return 0;
}
