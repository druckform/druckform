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
import type { KitDeclaration } from "./sources.js";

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
 * What an approval is tied to, read from the lockfile: registry, `git+<url>` or
 * `file:<real path>`. `kit add` and `kit install` store a kit for this origin, so it loads.
 */
export function lockedOrigin(decl: KitDeclaration, locked: LockedKit, lockDir: string): string {
  switch (decl.source.kind) {
    case "npm": {
      const registry = locked.registry ?? DEFAULT_REGISTRY;
      return registry.endsWith("/") ? registry : `${registry}/`;
    }
    case "git": {
      const hash = locked.resolved.lastIndexOf("#");
      return hash === -1 ? locked.resolved : locked.resolved.slice(0, hash);
    }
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
): KitEntry {
  const dir = installedDir(decl, locked, lockDir);
  if (dir === undefined || locked === undefined) {
    throw new Error(
      `Kit '${decl.name}' is listed in ${listFile} but not installed. Run druck kit install.`,
    );
  }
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

/**
 * The kits the project lists (or, outside a project, the user-wide list), loaded from the
 * cache, or in place for folder kits. A listed kit that is not installed is an error; nothing
 * is ever downloaded here.
 */
export function installedKits(project: Project | undefined): {
  kits: KitEntry[];
  listFile: string;
  lockFile: string;
} {
  const { file: listFile, kits: declared } = project
    ? { file: project.file, kits: project.kits }
    : readUserKits();
  return installedKitsOf(listFile, declared);
}

/** The kits `declared` in `listFile`, loaded as `installedKits` does. */
export function installedKitsOf(
  listFile: string,
  declared: KitDeclaration[],
): { kits: KitEntry[]; listFile: string; lockFile: string } {
  const lockFile = lockfileOf(listFile);
  const lockDir = path.dirname(lockFile);
  const locked = declared.length > 0 ? readLockfile(lockFile) : new Map<string, LockedKit>();
  const kits = declared.map((decl) =>
    loadInstalled(decl, locked.get(decl.name), listFile, lockDir),
  );
  return { kits, listFile, lockFile };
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
