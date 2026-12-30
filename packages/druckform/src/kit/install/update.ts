import { targetOf } from "./commands.js";
import { FetchError, lsRemoteRefs, npmVersions, parseNpmView, pickLsRemoteSha } from "./fetch.js";
import { type LockedKit, readLockfile } from "./lockfile.js";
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
    return { name: decl.name, source: "git-tag", locked: ref, newer: newerTags(output, ref) };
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
  t: ReturnType<typeof targetOf>,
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
  t: ReturnType<typeof targetOf>,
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
  return Promise.all(t.declared.map((d) => rowOf(d, lock.get(d.name), opts, t)));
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
