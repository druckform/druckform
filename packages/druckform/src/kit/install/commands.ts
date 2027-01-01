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
  type ProcRunner,
  packageSet,
  prepareLatexImage,
  warmLocalTectonic,
} from "../latex-image.js";
import type { KitEntry } from "../loader.js";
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
import { knownLockfilesFile, recordLockfile } from "./known-lockfiles.js";
import {
  type LockedKit,
  lockfileOf,
  lockMatches,
  readLockfile,
  resolvedFileSource,
  writeLockfile,
} from "./lockfile.js";
import {
  compareVersions,
  type KitDeclaration,
  type KitSource,
  parseAddSpec,
  parseKitDeclarations,
} from "./sources.js";
import { keepTarball } from "./tarballs.js";
import { unpackKit } from "./unpack.js";

export interface KitAddOptions {
  /** Add to the user-wide list even inside a project. */
  global: boolean;
  alias?: string;
  cwd: string;
  asker?: Asker;
  /** TEST ONLY: passed to `fetchKit` for npm kits. Never set from the command line. */
  npmSpecOverride?: string;
  /** TEST ONLY: runs `docker` and `tectonic` for the LaTeX preparation. Never set from the command line. */
  run?: ProcRunner;
}

/** The kit list a command works on: the project's `druckform.yaml`, or `<home>/kits.yaml`. */
export interface Target {
  listFile: string;
  lockFile: string;
  lockDir: string;
  declared: KitDeclaration[];
  userWide: boolean;
  /** No `druckform.yaml` in the folder or above. */
  noProject: boolean;
  /** The `druckform.yaml` in the folder or above, when there is one. */
  projectFile?: string;
  /** Where git runs. */
  fetchCwd: string;
  /** The project folder whose `.npmrc` registry settings apply; none for the user-wide list. */
  npmrcDir?: string;
}

export function targetOf(global: boolean, cwd: string): Target {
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
      ...(projectFile !== undefined ? { projectFile } : {}),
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
export interface Acquired {
  name: string;
  fetched: Fetched;
  check: KitCheckResult;
  entry: LockedKit;
  /** Removes the temp files; call on every path. */
  dispose(): void;
}

const CHECK_PREFIX = "druckform-kit-check-";

/** Fetches a kit, unpacks it to a temp folder and checks it. Nothing is stored. */
export async function acquire(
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
 * loads from what is written; a `.tgz` is also kept under its checksum. Returns the folder and
 * whether this call made it.
 */
export function store(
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
  if (a.fetched.kind === "tgz") keepTarball(tgz, integrity);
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

export function readIfThere(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/** Puts a file back as it was: its old text, or no file. */
export function restore(file: string, text: string | undefined): void {
  if (text === undefined) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, text, "utf8");
}

/** Writes the kit list and its lockfile; on failure puts both back, calls `undo` and rethrows. */
function writeListAndLock(
  t: Target,
  declared: KitDeclaration[],
  locked: Map<string, LockedKit>,
  undo: () => void = () => {},
): void {
  const listBefore = readIfThere(t.listFile);
  const lockBefore = readIfThere(t.lockFile);
  try {
    writeKitsBlock(t.listFile, declared);
    writeLockfile(t.lockFile, locked);
  } catch (err) {
    restore(t.listFile, listBefore);
    restore(t.lockFile, lockBefore);
    undo();
    throw err;
  }
}

/**
 * The lockfile entry when `name` is listed with `spec` (and `alias`, when given), locked with
 * this `integrity` and stored in the cache: then `kit add` would write nothing new.
 */
function installedAs(
  t: Target,
  name: string,
  spec: string,
  integrity: string | undefined,
  alias: string | undefined,
): LockedKit | undefined {
  const decl = t.declared.find((d) => d.name === name);
  if (decl === undefined || decl.spec !== spec || integrity === undefined) return undefined;
  if (decl.source.kind === "folder" || decl.source.kind === "user") return undefined;
  if (alias !== undefined && alias !== decl.alias) return undefined;
  const locked = readLockfile(t.lockFile).get(name);
  if (locked?.version === undefined || locked.integrity !== integrity) return undefined;
  if (!lockMatches(decl, locked, t.lockDir)) return undefined;
  try {
    const origin = lockedOrigin(decl, locked, t.lockDir);
    return quickCheckCached(cacheDir(name, locked.version, integrity, origin), origin)
      ? locked
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * For a `.tgz`: the listed `.tgz` kit locked with this file's checksum, wherever the file lies,
 * found without unpacking it. The list keeps its own source, so its origin, cache folder and
 * approval stay. Keeps a copy of the file when there is none yet.
 */
function installedTgz(
  source: Extract<KitSource, { kind: "tgz" }>,
  t: Target,
  alias: string | undefined,
): LockedKit | undefined {
  let integrity: string;
  try {
    integrity = integrityOf(source.path);
  } catch {
    return undefined;
  }
  const locked = readLockfile(t.lockFile);
  const decl = t.declared.find(
    (d) => d.source.kind === "tgz" && locked.get(d.name)?.integrity === integrity,
  );
  if (decl === undefined) return undefined;
  const same = installedAs(t, decl.name, decl.spec, integrity, alias);
  if (same !== undefined) {
    // The kit is installed; a copy that cannot be kept (read-only home, full disk) is no failure.
    try {
      keepTarball(source.path, integrity);
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      console.error(`Could not keep a copy of ${source.path}: ${text}`);
    }
  }
  return same;
}

/** What kit add prints after replacing an entry; undefined for a first add or the same version. */
export function changeLine(
  name: string,
  previous: LockedKit | undefined,
  next: LockedKit,
): string | undefined {
  if (previous?.version === undefined || next.version === undefined) return undefined;
  const order = compareVersions(next.version, previous.version);
  if (order === undefined || order === 0) return undefined;
  return order > 0
    ? `Updated '${name}' ${previous.version} → ${next.version}.`
    : `Replaced '${name}' ${previous.version} with ${next.version}.`;
}

/** How LaTeX preparation runs; `warmOnlyIfBuilt` for a `kit add` that changed nothing. */
interface PrepareOptions {
  run?: ProcRunner;
  /** Warm the local Tectonic cache only when the Docker image was just built. */
  warmOnlyIfBuilt?: boolean;
}

/**
 * Prepares the LaTeX packages `kits` list: the derived Docker image and the local Tectonic
 * cache. Prints what happened; never throws.
 */
export function prepareAfterChange(
  kits: KitEntry[],
  env: NodeJS.ProcessEnv,
  run?: ProcRunner,
  warmOnlyIfBuilt = false,
): void {
  const opts = { env, ...(run !== undefined ? { run } : {}) };
  const failedLine = (p: string): string => {
    const listing = kits.filter((k) => k.latex.includes(p)).map((k) => k.name);
    return `Kit '${listing.join(", ")}': LaTeX package '${p}' could not be loaded and is left out of the prepared image.`;
  };
  try {
    const outcome = prepareLatexImage(kits, opts);
    switch (outcome.kind) {
      case "built":
        console.log(`Prepared LaTeX packages for Docker renders (${outcome.image}).`);
        for (const p of outcome.failed) console.error(failedLine(p));
        break;
      case "no-docker":
        for (const kit of kits) {
          if (packageSet([kit]).length === 0) continue;
          console.error(
            `Docker is not available, so the LaTeX packages of '${kit.name}' were not prepared for Docker renders. Run druck kit install when Docker runs.`,
          );
        }
        break;
      case "no-base":
        console.error(
          "The druckform Docker image is not on this machine yet, so the LaTeX packages were not prepared. Run druck kit install after your first Docker render.",
        );
        break;
      case "failed":
        for (const p of outcome.failed) console.error(failedLine(p));
        break;
      case "build-failed":
        console.error(
          "The LaTeX packages of your kits do not load together, so nothing was prepared for Docker renders. Renders download them as needed.",
        );
        for (const p of outcome.failed) console.error(failedLine(p));
        break;
      default:
        break;
    }
    if (!warmOnlyIfBuilt || outcome.kind === "built") {
      for (const line of warmLocalTectonic(kits, opts)) console.error(line);
    }
  } catch (err) {
    console.error(
      `Could not prepare the LaTeX packages of your kits: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Prepares the LaTeX packages of the kits `declared` in `listFile`. A kit that does not load
 * leaves the set out; the approval step reports why.
 */
function prepareList(
  listFile: string,
  declared: KitDeclaration[],
  prep: PrepareOptions = {},
): void {
  let kits: KitEntry[];
  try {
    kits = installedKitsOf(listFile, declared, { noteMissingUserKits: true }).kits;
  } catch {
    return;
  }
  prepareAfterChange(kits, process.env, prep.run, prep.warmOnlyIfBuilt);
}

/**
 * After a change to `t`'s list (now `declared`): records the lockfile and prepares the LaTeX
 * packages. For the user-wide list inside a project, also the project's set when one of its
 * `user` references matches `affects`.
 */
export function afterChange(
  t: Target,
  declared: KitDeclaration[],
  affects: (d: KitDeclaration) => boolean,
  run?: ProcRunner,
  opts: { warmOnlyIfBuilt?: boolean } = {},
): void {
  const prep: PrepareOptions = { ...opts, ...(run !== undefined ? { run } : {}) };
  if (fs.existsSync(t.lockFile)) {
    try {
      recordLockfile(t.lockFile);
    } catch (err) {
      // Only `druck kit prune` reads the record; the change itself is done.
      console.error(
        `Could not record ${t.lockFile} in ${knownLockfilesFile()}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  prepareList(t.listFile, declared, prep);
  if (!t.userWide || t.projectFile === undefined) return;
  let project: ReturnType<typeof loadProject>;
  try {
    project = loadProject(t.projectFile);
  } catch {
    return;
  }
  if (project.kits.some((d) => d.source.kind === "user" && affects(d))) {
    prepareList(project.file, project.kits, prep);
  }
}

const NODE_MAJOR = Number(process.versions.node.split(".")[0]);

/** Reports what `check` found that does not stop installing. */
export function reportWarnings(name: string, check: KitCheckResult): void {
  for (const w of check.warnings) console.error(w);
  if (check.hasCode && NODE_MAJOR < 26) {
    console.error(
      `Kit '${name}' has code components; they run only on Node 26 or later. Upgrade to Node 26, or render with --engine docker.`,
    );
  }
}

/**
 * Asks for the kits among `declared` that need approval, in a terminal. Without one, says
 * which kits need `druck approve`. Installing is done either way.
 */
export async function approvalStep(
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
export function fail(err: unknown): number {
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
    const same =
      parsed.source.kind === "tgz" ? installedTgz(parsed.source, t, opts.alias) : undefined;
    if (same !== undefined) return await addUnchanged(same, t, opts, asker);
    const a = await acquire(parsed.name, parsed.source, {
      cwd: t.fetchCwd,
      ...(t.npmrcDir !== undefined ? { npmrcDir: t.npmrcDir } : {}),
      lockDir: t.lockDir,
      ...(opts.npmSpecOverride !== undefined ? { npmSpecOverride: opts.npmSpecOverride } : {}),
    });
    let declared: KitDeclaration[];
    let previous: LockedKit | undefined;
    try {
      const spec = specFor(parsed.source, a.entry.version, t);
      const unchanged = installedAs(t, a.name, spec, a.entry.integrity, opts.alias);
      if (unchanged !== undefined) return await addUnchanged(unchanged, t, opts, asker);
      declared = parseKitDeclarations(withKit(t.declared, a.name, spec, opts.alias), t.listFile);
      const decl = declared.find((d) => d.name === a.name) as KitDeclaration;
      const locked = readLockfile(t.lockFile);
      previous = locked.get(a.name);
      locked.set(a.name, a.entry);
      const stored = store(a, decl, t.lockDir);
      writeListAndLock(t, declared, locked, () => {
        if (stored?.created) removeFromCache(stored.dir);
      });
    } finally {
      a.dispose();
    }
    const change = changeLine(a.name, previous, a.entry);
    if (change !== undefined) {
      console.log(userWideLine(change, t));
    } else if (t.noProject) {
      console.log(`Added '${a.name}' for this user (no druckform.yaml here).`);
    } else if (t.userWide) {
      console.log(`Added '${a.name}' for this user (${t.listFile}).`);
    } else {
      console.log(`Added '${a.name}' to ${t.listFile}.`);
    }
    reportWarnings(a.name, a.check);
    return await finishAdd(a.name, t, declared, opts, asker);
  } catch (err) {
    return fail(err);
  }
}

/** Outside a project, says that a line of `kit add` is about the user-wide list. */
function userWideLine(line: string, t: Target): string {
  return t.noProject ? line.replace(/\.$/, " for this user (no druckform.yaml here).") : line;
}

/**
 * The end of every `kit add`: lockfile record, LaTeX preparation, approval. When nothing
 * changed, the local Tectonic cache is warmed only if the Docker image had to be built.
 */
async function finishAdd(
  name: string,
  t: Target,
  declared: KitDeclaration[],
  opts: KitAddOptions,
  asker: Asker,
  unchanged = false,
): Promise<number> {
  const added = (d: KitDeclaration): boolean => d.name === name;
  afterChange(t, declared, added, opts.run, { warmOnlyIfBuilt: unchanged });
  await approvalStep(t.listFile, declared.filter(added), asker);
  return 0;
}

/** `kit add` of a kit installed exactly so: writes nothing, still prepares and asks. */
async function addUnchanged(
  locked: LockedKit,
  t: Target,
  opts: KitAddOptions,
  asker: Asker,
): Promise<number> {
  console.log(userWideLine(`'${locked.name}' ${locked.version} is already installed.`, t));
  return await finishAdd(locked.name, t, t.declared, opts, asker, true);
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
  writeListAndLock(t, declared, locked);
  console.log(`Added '${name}' to ${t.listFile}, taken from your own kits.`);
  return await finishAdd(name, t, declared, opts, asker);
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
  /** TEST ONLY: runs `docker` and `tectonic` for the LaTeX preparation. Never set from the command line. */
  run?: ProcRunner;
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
    afterChange(t, t.declared, () => true, opts.run);
    await approvalStep(t.listFile, t.declared, asker);
    return 0;
  } catch (err) {
    return fail(err);
  }
}
