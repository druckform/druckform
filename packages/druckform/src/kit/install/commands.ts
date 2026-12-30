import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findProjectFile, loadProject } from "../../project/project.js";
import {
  ApprovalError,
  type Asker,
  ensureKitsApproved,
  kitsNeedingApproval,
  terminalAsker,
} from "../../sandbox/approvals.js";
import {
  describePermissions,
  NO_PERMISSIONS,
  type Permissions,
} from "../../sandbox/permissions.js";
import {
  cacheDir,
  integrityOf,
  quickCheckCached,
  removeFromCache,
  storeInCache,
  verifyCached,
} from "./cache.js";
import { checkKit, KitCheckError, type KitCheckResult } from "./check.js";
import { checkLockedGit, cleanupFetched, type Fetched, fetchKit, resolveGitRef } from "./fetch.js";
import { installedKitsOf, lockedOrigin } from "./installed.js";
import { readUserKits, writeKitsBlock } from "./kit-list-file.js";
import {
  type LockedKit,
  lockfileOf,
  lockMatches,
  readLockfile,
  resolvedFileSource,
  writeLockfile,
} from "./lockfile.js";
import {
  type KitDeclaration,
  type KitSource,
  parseAddSpec,
  parseKitDeclarations,
} from "./sources.js";
import { unpackKit } from "./unpack.js";

export interface KitAddOptions {
  /** Add to the user-wide list even inside a project. */
  global: boolean;
  alias?: string;
  cwd: string;
  asker?: Asker;
  /** TEST ONLY: passed to `fetchKit` for npm kits. Never set from the command line. */
  npmSpecOverride?: string;
}

/** The kit list a command works on: the project's `druckform.yaml`, or `<home>/kits.yaml`. */
interface Target {
  listFile: string;
  lockFile: string;
  lockDir: string;
  declared: KitDeclaration[];
  userWide: boolean;
  /** No `druckform.yaml` in the folder or above. */
  noProject: boolean;
  /** Where git runs. */
  fetchCwd: string;
  /** The project folder whose `.npmrc` registry settings apply; none for the user-wide list. */
  npmrcDir?: string;
}

function targetOf(global: boolean, cwd: string): Target {
  const start = path.resolve(cwd);
  const projectFile = findProjectFile(start);
  const fromList = (listFile: string, declared: KitDeclaration[], userWide: boolean): Target => {
    const lockFile = lockfileOf(listFile);
    return {
      listFile,
      lockFile,
      lockDir: path.dirname(lockFile),
      declared,
      userWide,
      noProject: projectFile === undefined,
      fetchCwd: userWide ? start : path.dirname(listFile),
      ...(userWide ? {} : { npmrcDir: path.dirname(listFile) }),
    };
  };
  if (!global && projectFile !== undefined) {
    const project = loadProject(projectFile);
    return fromList(project.file, project.kits, false);
  }
  const { file, kits } = readUserKits();
  return fromList(file, kits, true);
}

/** A kit fetched and checked, not yet stored or recorded. */
interface Acquired {
  name: string;
  fetched: Fetched;
  check: KitCheckResult;
  entry: LockedKit;
  /** Removes the temp files; call on every path. */
  dispose(): void;
}

const CHECK_PREFIX = "druckform-kit-check-";

/** Fetches a kit, unpacks it to a temp folder and checks it. Nothing is stored. */
async function acquire(
  name: string | undefined,
  source: KitSource,
  ctx: {
    cwd: string;
    npmrcDir?: string;
    lockDir: string;
    locked?: LockedKit;
    npmSpecOverride?: string;
  },
): Promise<Acquired> {
  const fetched = await fetchKit(name, source, {
    cwd: ctx.cwd,
    ...(ctx.npmrcDir !== undefined ? { npmrcDir: ctx.npmrcDir } : {}),
    ...(ctx.locked !== undefined ? { locked: ctx.locked } : {}),
    ...(ctx.npmSpecOverride !== undefined ? { npmSpecOverride: ctx.npmSpecOverride } : {}),
  });
  let unpacked: string | undefined;
  const dispose = (): void => {
    cleanupFetched(fetched);
    if (unpacked !== undefined) {
      makeWritable(unpacked);
      fs.rmSync(unpacked, { recursive: true, force: true });
    }
  };
  try {
    let dir: string;
    if (fetched.folder !== undefined) {
      dir = fetched.folder;
    } else {
      unpacked = fs.mkdtempSync(path.join(os.tmpdir(), CHECK_PREFIX));
      unpackKit(fetched.tgz as string, unpacked, { npmLayout: fetched.npmLayout });
      dir = unpacked;
    }
    const check = await checkKit(dir, name);
    const entry: LockedKit = {
      name: check.name,
      resolved: fetched.resolved,
      permissions: check.permissions,
    };
    if (fetched.kind === "tgz" || fetched.kind === "folder") {
      entry.resolved = resolvedFileSource(
        fetched.kind,
        fetched.resolved.slice("file:".length),
        ctx.lockDir,
      );
    }
    if (fetched.tgz !== undefined) {
      const version = fetched.version ?? check.version;
      if (version === undefined) {
        throw new KitCheckError(`Kit '${check.name}' has no "version" in its package.json.`);
      }
      entry.version = version;
      entry.integrity = integrityOf(fetched.tgz);
    }
    if (fetched.registry !== undefined) entry.registry = fetched.registry;
    if (fetched.ref !== undefined) entry.ref = fetched.ref;
    return { name: check.name, fetched, check, entry, dispose };
  } catch (err) {
    dispose();
    throw err;
  }
}

function makeWritable(p: string): void {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(p);
  } catch {
    return;
  }
  if (st.isSymbolicLink()) return;
  fs.chmodSync(p, st.isDirectory() ? 0o755 : 0o644);
  if (st.isDirectory()) for (const name of fs.readdirSync(p)) makeWritable(path.join(p, name));
}

/**
 * Stores a fetched archive in the cache for the origin the lockfile entry gives, so the kit
 * loads from what is written. Returns the folder and whether this call made it.
 */
function store(
  a: Acquired,
  decl: KitDeclaration,
  lockDir: string,
): { dir: string; created: boolean } | undefined {
  const { tgz, npmLayout } = a.fetched;
  const { version, integrity } = a.entry;
  if (tgz === undefined || version === undefined || integrity === undefined) return undefined;
  const origin = lockedOrigin(decl, a.entry, lockDir);
  const dir = cacheDir(a.name, version, integrity, origin);
  const existed = verifyCached(dir, origin);
  storeInCache(tgz, a.name, version, integrity, npmLayout, origin);
  return { dir, created: !existed };
}

/** The source text `kits:` gets for what `kit add` was given. */
function specFor(source: KitSource, version: string | undefined, t: Target): string {
  switch (source.kind) {
    case "npm":
      return source.range === "*" && version !== undefined ? `^${version}` : source.range;
    case "git":
      return `git+${source.url}#${source.ref}`;
    case "user":
      return "user";
    default: {
      if (t.userWide) return `file:${source.path}`;
      const rel = path.relative(path.dirname(t.listFile), source.path).split(path.sep).join("/");
      return `file:${rel.startsWith("../") || rel === ".." ? rel : `./${rel}`}`;
    }
  }
}

/** The `kits:` map as written, with `name` set to `spec` (in place, or appended). */
function withKit(
  declared: KitDeclaration[],
  name: string,
  spec: string,
  alias: string | undefined,
): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  const value = (s: string, a: string | undefined) =>
    a === undefined ? s : { source: s, alias: a };
  for (const d of declared) {
    raw[d.name] = d.name === name ? value(spec, alias ?? d.alias) : value(d.spec, d.alias);
  }
  if (!(name in raw)) raw[name] = value(spec, alias);
  return raw;
}

function readIfThere(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/** Puts a file back as it was: its old text, or no file. */
function restore(file: string, text: string | undefined): void {
  if (text === undefined) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, text, "utf8");
}

const NODE_MAJOR = Number(process.versions.node.split(".")[0]);

/** Reports what `check` found that does not stop installing. */
function reportWarnings(name: string, check: KitCheckResult): void {
  for (const w of check.warnings) console.error(w);
  if (check.hasCode && NODE_MAJOR < 26) {
    console.error(`Kit '${name}' has code components; they run only on Node 26 or later.`);
  }
}

/**
 * Asks for the kits among `declared` that need approval, in a terminal. Without one, says
 * which kits need `druck approve`. Installing is done either way.
 */
async function approvalStep(
  listFile: string,
  declared: KitDeclaration[],
  asker: Asker,
): Promise<void> {
  const { kits, notes } = installedKitsOf(listFile, declared, { noteMissingUserKits: true });
  for (const note of notes) console.error(note);
  const pending = kitsNeedingApproval(kits);
  if (pending.length === 0) return;
  if (!asker.interactive) {
    for (const kit of pending) {
      console.log(
        `Kit '${kit.name}' wants to: ${describePermissions(kit.permissions).join("; ")}. Run druck approve to allow it.`,
      );
    }
    return;
  }
  try {
    await ensureKitsApproved(
      pending,
      asker,
      undefined,
      "Not approved. Run druck approve to allow it later.",
    );
  } catch (err) {
    if (!(err instanceof ApprovalError)) throw err;
    console.error(err.message);
  }
}

/** Prints an error the user can act on; returns the exit code. */
function fail(err: unknown): number {
  if (!(err instanceof Error)) throw err;
  console.error(err.message);
  return 1;
}

/** `druck kit add <spec>`: fetches, checks, stores and records a kit. Returns the exit code. */
export async function kitAdd(arg: string, opts: KitAddOptions): Promise<number> {
  const asker = opts.asker ?? terminalAsker();
  try {
    const t = targetOf(opts.global, opts.cwd);
    const parsed = parseAddSpec(arg, path.resolve(opts.cwd));
    if (parsed.source.kind === "user") {
      return await addReference(parsed.name as string, t, opts, asker);
    }
    const a = await acquire(parsed.name, parsed.source, {
      cwd: t.fetchCwd,
      ...(t.npmrcDir !== undefined ? { npmrcDir: t.npmrcDir } : {}),
      lockDir: t.lockDir,
      ...(opts.npmSpecOverride !== undefined ? { npmSpecOverride: opts.npmSpecOverride } : {}),
    });
    let declared: KitDeclaration[];
    try {
      const spec = specFor(parsed.source, a.entry.version, t);
      declared = parseKitDeclarations(withKit(t.declared, a.name, spec, opts.alias), t.listFile);
      const decl = declared.find((d) => d.name === a.name) as KitDeclaration;
      const locked = readLockfile(t.lockFile);
      locked.set(a.name, a.entry);
      const listBefore = readIfThere(t.listFile);
      const lockBefore = readIfThere(t.lockFile);
      const stored = store(a, decl, t.lockDir);
      try {
        writeKitsBlock(t.listFile, declared);
        writeLockfile(t.lockFile, locked);
      } catch (err) {
        restore(t.listFile, listBefore);
        restore(t.lockFile, lockBefore);
        if (stored?.created) removeFromCache(stored.dir);
        throw err;
      }
    } finally {
      a.dispose();
    }
    if (t.noProject) {
      console.log(`Added '${a.name}' for this user (no druckform.yaml here).`);
    } else if (t.userWide) {
      console.log(`Added '${a.name}' for this user (${t.listFile}).`);
    } else {
      console.log(`Added '${a.name}' to ${t.listFile}.`);
    }
    reportWarnings(a.name, a.check);
    await approvalStep(
      t.listFile,
      declared.filter((d) => d.name === a.name),
      asker,
    );
    return 0;
  } catch (err) {
    return fail(err);
  }
}

/** The lockfile entry of a `user` reference: it pins nothing. */
function referenceEntry(name: string): LockedKit {
  return { name, resolved: "user", permissions: NO_PERMISSIONS };
}

/**
 * `druck kit add user:<name>`: lists a reference to the user-wide kit in the project, once
 * that kit loads. Fetches nothing.
 */
async function addReference(
  name: string,
  t: Target,
  opts: KitAddOptions,
  asker: Asker,
): Promise<number> {
  if (opts.global) {
    throw new Error("'user:' adds a reference to a project; it cannot be used with -g.");
  }
  if (t.userWide) {
    throw new Error("'user:' adds a reference to a project, but there is no druckform.yaml here.");
  }
  const declared = parseKitDeclarations(withKit(t.declared, name, "user", opts.alias), t.listFile);
  const added = declared.filter((d) => d.name === name);
  // Stops with the not-installed message when the user-wide list lacks the kit.
  installedKitsOf(t.listFile, added);
  const locked = readLockfile(t.lockFile);
  locked.set(name, referenceEntry(name));
  const listBefore = readIfThere(t.listFile);
  const lockBefore = readIfThere(t.lockFile);
  try {
    writeKitsBlock(t.listFile, declared);
    writeLockfile(t.lockFile, locked);
  } catch (err) {
    restore(t.listFile, listBefore);
    restore(t.lockFile, lockBefore);
    throw err;
  }
  console.log(`Added '${name}' to ${t.listFile}, taken from your own kits.`);
  await approvalStep(t.listFile, added, asker);
  return 0;
}

/** `druck kit remove <name>`: takes a kit out of the list and the lockfile; the cache stays. */
export function kitRemove(name: string, opts: { global: boolean; cwd: string }): number {
  try {
    const t = targetOf(opts.global, opts.cwd);
    if (!t.declared.some((d) => d.name === name)) {
      console.error(`Kit '${name}' is not listed in ${t.listFile}.`);
      return 1;
    }
    writeKitsBlock(
      t.listFile,
      t.declared.filter((d) => d.name !== name),
    );
    const locked = readLockfile(t.lockFile);
    if (locked.delete(name)) writeLockfile(t.lockFile, locked);
    console.log(`Removed '${name}' from ${t.listFile}.`);
    return 0;
  } catch (err) {
    return fail(err);
  }
}

function permissionsKey(p: Permissions): string {
  return JSON.stringify([p.network, p.readProject, p.writeProject, p.programs, [...p.env].sort()]);
}

/** What `writeLockfile` writes for an entry, as one comparable text. */
function entryKey(k: LockedKit): string {
  return JSON.stringify([
    k.version,
    k.resolved,
    k.registry,
    k.ref,
    k.integrity,
    permissionsKey(k.permissions),
  ]);
}

function sameLock(a: Map<string, LockedKit>, b: Map<string, LockedKit>): boolean {
  if (a.size !== b.size) return false;
  for (const [name, k] of a) {
    const other = b.get(name);
    if (other === undefined || entryKey(other) !== entryKey(k)) return false;
  }
  return true;
}

/** Whether the cache holds exactly what `locked` records, re-hashed. */
function cachedAndVerified(decl: KitDeclaration, locked: LockedKit, lockDir: string): boolean {
  if (locked.version === undefined || locked.integrity === undefined) return false;
  const origin = lockedOrigin(decl, locked, lockDir);
  let dir: string;
  try {
    dir = cacheDir(decl.name, locked.version, locked.integrity, origin);
  } catch {
    return false;
  }
  return quickCheckCached(dir, origin) && verifyCached(dir, origin);
}

/**
 * `druck kit install`: makes the cache match the lockfile, resolving kits the lockfile does not
 * answer, then asks for approvals. Returns the exit code.
 */
export async function kitInstall(opts: {
  global: boolean;
  cwd: string;
  asker?: Asker;
}): Promise<number> {
  const asker = opts.asker ?? terminalAsker();
  try {
    const t = targetOf(opts.global, opts.cwd);
    if (t.declared.length === 0) {
      console.log(`No kits are listed in ${t.listFile}.`);
      return 0;
    }
    const before = readLockfile(t.lockFile);
    const after = new Map<string, LockedKit>();
    for (const decl of t.declared) {
      if (decl.source.kind === "user") {
        after.set(decl.name, referenceEntry(decl.name));
        console.log(`  ${decl.name}: from your own kits`);
        continue;
      }
      const previous = before.get(decl.name);
      let locked =
        previous !== undefined && lockMatches(decl, previous, t.lockDir) ? previous : undefined;
      if (locked !== undefined && decl.source.kind === "git") {
        // The lockfile's commit must still be what the tag names; a branch moves on.
        const { url, ref } = decl.source;
        const target = await resolveGitRef(decl.name, url, ref, t.fetchCwd);
        if (checkLockedGit(decl.name, locked, ref, target) === "refresh") locked = undefined;
      }
      if (
        locked !== undefined &&
        decl.source.kind !== "folder" &&
        cachedAndVerified(decl, locked, t.lockDir)
      ) {
        after.set(decl.name, locked);
        console.log(`  ${decl.name} ${locked.version}: already installed`);
        continue;
      }
      const a = await acquire(decl.name, decl.source, {
        cwd: t.fetchCwd,
        ...(t.npmrcDir !== undefined ? { npmrcDir: t.npmrcDir } : {}),
        lockDir: t.lockDir,
        ...(locked !== undefined ? { locked } : {}),
      });
      try {
        store(a, decl, t.lockDir);
      } finally {
        a.dispose();
      }
      after.set(decl.name, a.entry);
      reportWarnings(a.name, a.check);
      const what = decl.source.kind === "folder" ? "used in place" : "installed";
      const version = a.entry.version !== undefined ? ` ${a.entry.version}` : "";
      console.log(`  ${decl.name}${version}: ${what}`);
    }
    if (!sameLock(before, after) || readIfThere(t.lockFile) === undefined) {
      writeLockfile(t.lockFile, after);
      console.log(`Wrote ${t.lockFile}.`);
    }
    await approvalStep(t.listFile, t.declared, asker);
    return 0;
  } catch (err) {
    return fail(err);
  }
}
