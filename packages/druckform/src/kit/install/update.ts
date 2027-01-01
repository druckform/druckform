import { type Asker, terminalAsker } from "../../sandbox/approvals.js";
import { NO_PERMISSIONS } from "../../sandbox/permissions.js";
import type { ProcRunner } from "../latex-image.js";
import { removeFromCache } from "./cache.js";
import {
  type Acquired,
  acquire,
  afterChange,
  approvalStep,
  changeLine,
  fail,
  readIfThere,
  reportWarnings,
  restore,
  store,
  type Target,
  targetOf,
} from "./commands.js";
import { FetchError, lsRemoteRefs, npmVersions, parseNpmView, pickLsRemoteSha } from "./fetch.js";
import { type LockedKit, readLockfile, writeLockfile } from "./lockfile.js";
import { compareVersions, GIT_SHA, type KitDeclaration, maxSatisfying } from "./sources.js";

/** One kit of `druck kit outdated`. */
export type OutdatedRow =
  | { name: string; source: "npm"; locked: string; wanted?: string; latest?: string }
  | { name: string; source: "git-tag"; locked: string; newer: string[] }
  | { name: string; source: "git-branch"; locked: string; head: string; moved: boolean }
  | { name: string; source: "pinned" | "user-wide" }
  | { name: string; source: "unreachable"; reason: string };

export interface OutdatedOptions {
  global: boolean;
  cwd: string;
  /**
   * TEST ONLY: kit name → the JSON `npm view <name> versions dist-tags --json` would print;
   * npm does not run for these kits. Never set it outside tests.
   */
  npmViewOverride?: Record<string, string>;
  /** The folder temp files are made in; defaults to `os.tmpdir()`. */
  tmpRoot?: string;
}

/** Shown in the Locked column when the lockfile has no entry for a kit. */
const NOT_LOCKED = "-";

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

/** The first line of what went wrong: the tool's own error text when there is one. */
function reasonOf(err: unknown): string {
  const text = err instanceof FetchError && err.detail ? err.detail : (err as Error).message;
  return (
    String(text)
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l !== "") ?? "unknown error"
  );
}

/** A ref without its `refs/tags/` or `refs/heads/` prefix, as tags and branches are compared. */
function shortRef(ref: string): string {
  for (const prefix of ["refs/tags/", "refs/heads/"]) {
    if (ref.startsWith(prefix)) return ref.slice(prefix.length);
  }
  return ref;
}

/** The tags in `ls-remote` output (annotated tags once), newer than `locked`, oldest first. */
function newerTags(output: string, locked: string): string[] {
  const tags = new Set<string>();
  for (const line of output.split("\n")) {
    const name = line.trim().split(/\s+/)[1];
    if (name?.startsWith("refs/tags/"))
      tags.add(name.slice("refs/tags/".length).replace(/\^\{\}$/, ""));
  }
  return [...tags]
    .filter((t) => (compareVersions(t, locked) ?? 0) > 0)
    .sort((a, b) => compareVersions(a, b) ?? 0);
}

async function gitRow(
  decl: KitDeclaration,
  url: string,
  ref: string,
  locked: LockedKit | undefined,
  cwd: string,
): Promise<OutdatedRow> {
  const output = await lsRemoteRefs(decl.name, url, ref, cwd);
  const target = pickLsRemoteSha(output, ref);
  if (target === undefined) {
    return {
      name: decl.name,
      source: "unreachable",
      reason: `${url} has no tag or branch '${ref}'`,
    };
  }
  if (target.kind === "tag") {
    const tag = shortRef(ref);
    return { name: decl.name, source: "git-tag", locked: tag, newer: newerTags(output, tag) };
  }
  const lockedSha = locked?.resolved.slice(locked.resolved.lastIndexOf("#") + 1);
  const pinned = lockedSha !== undefined && GIT_SHA.test(lockedSha) ? lockedSha : undefined;
  return {
    name: decl.name,
    source: "git-branch",
    locked: pinned !== undefined ? shortSha(pinned) : NOT_LOCKED,
    head: shortSha(target.sha),
    moved: pinned !== target.sha,
  };
}

async function npmRow(
  decl: KitDeclaration,
  range: string,
  locked: LockedKit | undefined,
  opts: OutdatedOptions,
  t: Target,
): Promise<OutdatedRow> {
  const override = opts.npmViewOverride?.[decl.name];
  const { versions, latest } =
    override !== undefined
      ? parseNpmView(override)
      : await npmVersions(decl.name, {
          cwd: t.fetchCwd,
          ...(t.npmrcDir !== undefined ? { npmrcDir: t.npmrcDir } : {}),
          ...(opts.tmpRoot !== undefined ? { tmpRoot: opts.tmpRoot } : {}),
          ...(locked?.registry !== undefined ? { registry: locked.registry } : {}),
        });
  const wanted = maxSatisfying(versions, range);
  return {
    name: decl.name,
    source: "npm",
    locked: locked?.version ?? NOT_LOCKED,
    ...(wanted !== undefined ? { wanted } : {}),
    ...(latest !== undefined ? { latest } : {}),
  };
}

async function rowOf(
  decl: KitDeclaration,
  locked: LockedKit | undefined,
  opts: OutdatedOptions,
  t: Target,
): Promise<OutdatedRow> {
  const s = decl.source;
  try {
    switch (s.kind) {
      case "user":
        return { name: decl.name, source: "user-wide" };
      case "npm":
        return await npmRow(decl, s.range, locked, opts, t);
      case "git":
        if (GIT_SHA.test(s.ref)) return { name: decl.name, source: "pinned" };
        return await gitRow(decl, s.url, s.ref, locked, t.fetchCwd);
      default:
        return { name: decl.name, source: "pinned" };
    }
  } catch (err) {
    return { name: decl.name, source: "unreachable", reason: reasonOf(err) };
  }
}

/**
 * What is newer for each kit of the project's list (or the user-wide list with `global`). A
 * source that cannot be reached becomes an `unreachable` row; nothing is installed or written.
 */
export async function outdatedRows(opts: OutdatedOptions): Promise<OutdatedRow[]> {
  const t = targetOf(opts.global, opts.cwd);
  const lock = readLockfile(t.lockFile);
  return rowsOf(t.declared, lock, opts, t);
}

function rowsOf(
  declared: KitDeclaration[],
  lock: Map<string, LockedKit>,
  opts: OutdatedOptions,
  t: Target,
): Promise<OutdatedRow[]> {
  return Promise.all(declared.map((d) => rowOf(d, lock.get(d.name), opts, t)));
}

/** The table cells of a row: Kit, Locked, Wanted, Latest/Newer. */
function cells(r: OutdatedRow): [string, string, string, string] {
  switch (r.source) {
    case "npm":
      return [r.name, r.locked, r.wanted ?? "-", r.latest ?? "-"];
    case "git-tag":
      return [r.name, r.locked, "-", r.newer.length > 0 ? r.newer.join(", ") : "-"];
    case "git-branch":
      return [r.name, r.locked, "-", r.moved ? `${r.head} (moved)` : r.head];
    case "pinned":
      return [r.name, "pinned", "", ""];
    case "user-wide":
      return [r.name, "user-wide", "", ""];
    default:
      return [r.name, "", "", `unreachable: ${r.reason}`];
  }
}

function table(rows: OutdatedRow[]): string[] {
  const all = [["Kit", "Locked", "Wanted", "Latest/Newer"], ...rows.map(cells)];
  const widths = [0, 1, 2].map((i) => Math.max(...all.map((c) => (c[i] as string).length)));
  return all.map((c) =>
    c
      .map((cell, i) => (i < 3 ? cell.padEnd(widths[i] as number) : cell))
      .join("  ")
      .trimEnd(),
  );
}

/** `druck kit outdated`: lists what is newer for each kit. Returns the exit code. */
export async function kitOutdated(opts: OutdatedOptions & { json: boolean }): Promise<number> {
  try {
    const rows = await outdatedRows(opts);
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
      return 0;
    }
    if (rows.length === 0) {
      console.log(`No kits are listed in ${targetOf(opts.global, opts.cwd).listFile}.`);
      return 0;
    }
    for (const line of table(rows)) console.log(line);
    return 0;
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    console.error(err.message);
    return 1;
  }
}

export interface UpdateOptions {
  /** Only this kit; all kits of the list when omitted. */
  name?: string;
  global: boolean;
  cwd: string;
  asker?: Asker;
  /** TEST ONLY: runs `docker` and `tectonic` for the LaTeX preparation. Never set from the command line. */
  run?: ProcRunner;
  /**
   * TEST ONLY: kit name → the spec npm packs for it (such as a local folder) instead of
   * `<name>@<version>` from the registry. Never set it outside tests.
   */
  npmSpecOverride?: Record<string, string>;
  /**
   * TEST ONLY: kit name → the JSON `npm view <name> versions dist-tags --json` would print;
   * npm does not run for these kits. Never set it outside tests.
   */
  npmViewOverride?: Record<string, string>;
}

/** A kit `update` moves, and the lockfile entry it is fetched as (none: resolve afresh). */
interface Move {
  decl: KitDeclaration;
  previous: LockedKit | undefined;
  fetchAs: LockedKit | undefined;
}

/** For a kit that stays: how to move it on purpose. */
function staysLine(name: string, url: string, ref: string, newer: string | undefined): string {
  return `Kit '${name}' stays at ${ref}. To move it, run druck kit add git+${url}#${newer ?? "<new ref>"}.`;
}

/** What `update` does with a kit: move it, print a line, or nothing. */
function planOf(
  row: OutdatedRow,
  decl: KitDeclaration,
  previous: LockedKit | undefined,
): Move | string | undefined {
  const s = decl.source;
  switch (row.source) {
    case "unreachable":
      throw new Error(`Could not look for updates of '${row.name}': ${row.reason}`);
    case "npm": {
      const { wanted } = row;
      if (wanted === undefined || wanted === previous?.version) return undefined;
      // No checksum: the version is new, its checksum is recorded, not compared.
      const fetchAs: LockedKit = {
        name: decl.name,
        resolved: `npm:${decl.name}@${wanted}`,
        version: wanted,
        permissions: previous?.permissions ?? NO_PERMISSIONS,
        ...(previous?.registry !== undefined ? { registry: previous.registry } : {}),
      };
      return { decl, previous, fetchAs };
    }
    case "git-branch":
      return row.moved ? { decl, previous, fetchAs: undefined } : undefined;
    case "git-tag":
      return s.kind === "git" ? staysLine(decl.name, s.url, s.ref, row.newer.at(-1)) : undefined;
    case "pinned":
      return s.kind === "git" ? staysLine(decl.name, s.url, s.ref, undefined) : undefined;
    default:
      return undefined;
  }
}

/** The line printed for a moved kit. */
function updatedLine(m: Move, a: Acquired): string {
  const name = m.decl.name;
  if (m.decl.source.kind === "git") {
    const sha = (r: string | undefined) =>
      r === undefined ? "-" : shortSha(r.slice(r.lastIndexOf("#") + 1));
    return `Updated '${name}' ${sha(m.previous?.resolved)} → ${sha(a.entry.resolved)}.`;
  }
  return changeLine(name, m.previous, a.entry) ?? `Updated '${name}' to ${a.entry.version}.`;
}

/**
 * Fetches, checks and stores every moved kit, then writes the lockfile once. If any kit fails,
 * nothing is written and what was stored is removed.
 */
async function applyMoves(moves: Move[], t: Target, opts: UpdateOptions): Promise<Acquired[]> {
  const acquired: Acquired[] = [];
  try {
    for (const m of moves) {
      const npmSpecOverride = opts.npmSpecOverride?.[m.decl.name];
      acquired.push(
        await acquire(m.decl.name, m.decl.source, {
          cwd: t.fetchCwd,
          ...(t.npmrcDir !== undefined ? { npmrcDir: t.npmrcDir } : {}),
          lockDir: t.lockDir,
          ...(m.fetchAs !== undefined ? { locked: m.fetchAs } : {}),
          ...(npmSpecOverride !== undefined ? { npmSpecOverride } : {}),
        }),
      );
    }
    const lockBefore = readIfThere(t.lockFile);
    const next = readLockfile(t.lockFile);
    const created: string[] = [];
    try {
      moves.forEach((m, i) => {
        const a = acquired[i] as Acquired;
        const stored = store(a, m.decl, t.lockDir);
        if (stored?.created) created.push(stored.dir);
        next.set(m.decl.name, a.entry);
      });
      writeLockfile(t.lockFile, next);
    } catch (err) {
      restore(t.lockFile, lockBefore);
      for (const dir of created) removeFromCache(dir);
      throw err;
    }
    return acquired;
  } finally {
    for (const a of acquired) a.dispose();
  }
}

/**
 * `druck kit update [name]`: moves npm kits to the newest version in their range and git
 * branches to their head, then prepares and asks for approvals. Returns the exit code.
 */
export async function kitUpdate(opts: UpdateOptions): Promise<number> {
  const asker = opts.asker ?? terminalAsker();
  try {
    const t = targetOf(opts.global, opts.cwd);
    if (opts.name !== undefined && !t.declared.some((d) => d.name === opts.name)) {
      console.error(`Kit '${opts.name}' is not listed in ${t.listFile}.`);
      return 1;
    }
    const selected = t.declared.filter((d) => opts.name === undefined || d.name === opts.name);
    const lock = readLockfile(t.lockFile);
    const rows = await rowsOf(selected, lock, opts, t);
    const moves: Move[] = [];
    const stays: string[] = [];
    rows.forEach((row, i) => {
      const decl = selected[i] as KitDeclaration;
      const plan = planOf(row, decl, lock.get(decl.name));
      if (typeof plan === "string") stays.push(plan);
      else if (plan !== undefined) moves.push(plan);
    });
    const acquired = await applyMoves(moves, t, opts);
    moves.forEach((m, i) => {
      const a = acquired[i] as Acquired;
      console.log(updatedLine(m, a));
      reportWarnings(a.name, a.check);
    });
    for (const line of stays) console.log(line);
    if (moves.length === 0) {
      console.log("All kits are up to date.");
      return 0;
    }
    const moved = (d: KitDeclaration): boolean => moves.some((m) => m.decl.name === d.name);
    afterChange(t, t.declared, moved, opts.run);
    await approvalStep(t.listFile, t.declared.filter(moved), asker);
    return 0;
  } catch (err) {
    return fail(err);
  }
}
