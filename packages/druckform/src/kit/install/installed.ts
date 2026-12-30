import fs from "node:fs";
import path from "node:path";
import type { Project } from "../../project/project.js";
import type { ResolvedTemplate } from "../../sdk/types.js";
import { type KitEntry, loadKitFolder } from "../loader.js";
import { checkVersions } from "../versions.js";
import { cacheDir, quickCheckCached } from "./cache.js";
import { checkSymlinks, codeComponents, DRUCKFORM_VERSION, nameMismatch } from "./check.js";
import { readUserKits } from "./kit-list-file.js";
import { type LockedKit, lockfileOf, lockMatches, readLockfile } from "./lockfile.js";
import { gitOrigin, type KitDeclaration, type KitSource } from "./sources.js";

const DEFAULT_REGISTRY = "https://registry.npmjs.org/";

function realOr(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * What an approval is tied to, read from the lockfile: registry, `git+<url>` (`git+<url>#<sha>`
 * for a raw commit) or `file:<real path>`. `kit add` and `kit install` store a kit for this origin, so it loads.
 */
export function lockedOrigin(decl: KitDeclaration, locked: LockedKit, lockDir: string): string {
  switch (decl.source.kind) {
    case "npm": {
      const registry = locked.registry ?? DEFAULT_REGISTRY;
      return registry.endsWith("/") ? registry : `${registry}/`;
    }
    case "git":
      return gitOrigin(decl.source.url, decl.source.ref);
    default:
      return `file:${realOr(path.resolve(lockDir, locked.resolved.slice("file:".length)))}`;
  }
}

/** The folder a listed kit is loaded from, or undefined when it is not installed. */
function installedDir(
  decl: KitDeclaration,
  locked: LockedKit | undefined,
  lockDir: string,
): string | undefined {
  if (locked === undefined || !lockMatches(decl, locked, lockDir)) return undefined;
  if (decl.source.kind === "folder") {
    const dir = realOr(path.resolve(lockDir, locked.resolved.slice("file:".length)));
    return isDirectory(dir) ? dir : undefined;
  }
  if (locked.version === undefined || locked.integrity === undefined) return undefined;
  // Checked by size and the stored digest file, not by re-hashing: `install` re-hashes.
  // The origin comes from the lockfile: a kit stored for another origin is not installed.
  const origin = lockedOrigin(decl, locked, lockDir);
  const dir = cacheDir(decl.name, locked.version, locked.integrity, origin);
  return quickCheckCached(dir, origin) ? dir : undefined;
}

function loadInstalled(
  decl: KitDeclaration,
  locked: LockedKit | undefined,
  listFile: string,
  lockDir: string,
  notInstalled: () => Error = () =>
    new Error(
      `Kit '${decl.name}' is listed in ${listFile} but not installed. Run druck kit install.`,
    ),
): KitEntry {
  const dir = installedDir(decl, locked, lockDir);
  if (dir === undefined || locked === undefined) throw notInstalled();
  if (decl.source.kind === "folder") {
    // A folder kit is used in place, so it is checked on every load.
    try {
      checkSymlinks(dir);
    } catch (err) {
      throw new Error(`Kit '${decl.name}': ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const kit = loadKitFolder(dir);
  if (kit.name !== decl.name) throw new Error(nameMismatch(decl.name, dir, kit.name));
  const verdict = checkVersions(kit.name, kit.versions, DRUCKFORM_VERSION);
  if (verdict.level === "error") throw new Error(verdict.message);
  const warnings = verdict.level === "warning" && verdict.message ? [verdict.message] : [];
  return {
    ...kit,
    install: {
      origin: lockedOrigin(decl, locked, lockDir),
      source: decl.source.kind,
      spec: decl.spec,
      ...(decl.alias !== undefined ? { alias: decl.alias } : {}),
      // The same files `checkKit` bundles, without bundling them.
      hasCode: codeComponents(kit).length > 0,
    },
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/** A project uses a kit from the user-wide list that is not installed there. */
export class UserKitMissingError extends Error {
  constructor(name: string, source: string) {
    super(
      `The project uses '${name}' from your own kits, but it is not installed. Install it with druck kit add -g ${source}, or through the skill that provides it.`,
    );
    this.name = "UserKitMissingError";
  }
}

export interface InstalledKitsOptions {
  /**
   * Leave out a kit the project takes from the user-wide list that is not installed there,
   * and say so in `notes`, instead of stopping. For `kit list` and `doctor`.
   */
  noteMissingUserKits?: boolean;
}

export interface InstalledKits {
  kits: KitEntry[];
  listFile: string;
  lockFile: string;
  /** With `noteMissingUserKits`: why a referenced user-wide kit was left out. */
  notes: string[];
}

/**
 * The kits the project lists (or, outside a project, the user-wide list), loaded from the
 * cache, or in place for folder kits. A `user` reference loads the kit of the user-wide list.
 * A listed kit that is not installed is an error; nothing is ever downloaded here.
 */
export function installedKits(
  project: Project | undefined,
  opts: InstalledKitsOptions = {},
): InstalledKits {
  const { file: listFile, kits: declared } = project
    ? { file: project.file, kits: project.kits }
    : readUserKits();
  return installedKitsOf(listFile, declared, opts);
}

interface UserWideList {
  file: string;
  kits: KitDeclaration[];
  locked: Map<string, LockedKit>;
  lockDir: string;
}

function readUserWideList(): UserWideList {
  const { file, kits } = readUserKits();
  const lockFile = lockfileOf(file);
  const locked = kits.length > 0 ? readLockfile(lockFile) : new Map<string, LockedKit>();
  return { file, kits, locked, lockDir: path.dirname(lockFile) };
}

/**
 * The user-wide kit a `user` reference names, loaded as a user-wide kit (its origin, folder,
 * version check and warnings), with the reference's alias.
 */
function loadReferenced(decl: KitDeclaration, user: UserWideList): KitEntry {
  const listed = user.kits.find((k) => k.name === decl.name);
  if (listed === undefined) throw new UserKitMissingError(decl.name, decl.name);
  const kit = loadInstalled(
    listed,
    user.locked.get(listed.name),
    user.file,
    user.lockDir,
    () => new UserKitMissingError(decl.name, listed.spec),
  );
  const { alias: _userAlias, ...install } = kit.install as NonNullable<KitEntry["install"]>;
  return {
    ...kit,
    install: {
      ...install,
      source: "user",
      spec: decl.spec,
      ...(decl.alias !== undefined ? { alias: decl.alias } : {}),
      // The user-wide list never holds a `user` reference (`readUserKits` refuses one).
      user: { source: listed.source.kind as Exclude<KitSource["kind"], "user">, spec: listed.spec },
    },
  };
}

/** The kits `declared` in `listFile`, loaded as `installedKits` does. */
export function installedKitsOf(
  listFile: string,
  declared: KitDeclaration[],
  opts: InstalledKitsOptions = {},
): InstalledKits {
  const lockFile = lockfileOf(listFile);
  const lockDir = path.dirname(lockFile);
  const locked = declared.length > 0 ? readLockfile(lockFile) : new Map<string, LockedKit>();
  let user: UserWideList | undefined;
  const kits: KitEntry[] = [];
  const notes: string[] = [];
  for (const decl of declared) {
    if (decl.source.kind !== "user") {
      kits.push(loadInstalled(decl, locked.get(decl.name), listFile, lockDir));
      continue;
    }
    user ??= readUserWideList();
    try {
      kits.push(loadReferenced(decl, user));
    } catch (err) {
      if (!(opts.noteMissingUserKits && err instanceof UserKitMissingError)) throw err;
      notes.push(err.message);
    }
  }
  return { kits, listFile, lockFile, notes };
}

/** The local warning for the installed kits among `kits`; undefined when there are none. */
export function localKitWarning(kits: KitEntry[]): string | undefined {
  const names = kits.filter((k) => k.install !== undefined).map((k) => `'${k.name}'`);
  if (names.length === 0) return undefined;
  if (names.length === 1) {
    return `The kit ${names[0]} is installed from outside druckform. Its LaTeX is not contained when rendering locally; render with --engine docker to contain it.`;
  }
  return `The kits ${names.join(", ")} are installed from outside druckform. Their LaTeX is not contained when rendering locally; render with --engine docker to contain it.`;
}

/** The kits a resolved template uses: those it activates and those whose templates it extends. */
export function usedKits(resolved: ResolvedTemplate, kits: Map<string, KitEntry>): KitEntry[] {
  const names = new Set(resolved.kits.map((k) => k.name));
  for (const kit of kits.values()) {
    if (resolved.extendsChain.some((t) => kit.templates.has(t))) names.add(kit.name);
  }
  return [...kits.values()].filter((k) => names.has(k.name));
}
