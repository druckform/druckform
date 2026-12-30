import fs from "node:fs";
import path from "node:path";

export type KitSource =
  | { kind: "npm"; range: string }
  | { kind: "git"; url: string; ref: string }
  | { kind: "tgz"; path: string }
  | { kind: "folder"; path: string }
  /** A project's reference to the kit of this name in the user-wide list. */
  | { kind: "user" };

export interface KitDeclaration {
  name: string;
  source: KitSource;
  /** The source text as written. */
  spec: string;
  alias?: string;
}

type Num = number | undefined;
interface Partial3 {
  major: Num;
  minor: Num;
  patch: Num;
}
type Triple = [number, number, number];

const PART = String.raw`(\d+|[xX*])`;
const PARTIAL = new RegExp(`^v?${PART}(?:\\.${PART})?(?:\\.${PART})?(?:-([0-9A-Za-z.-]+))?$`);
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const OPERATOR = /^(\^|~|>=|<=|>|<|=)?\s*(.*)$/;

function num(s: string | undefined): Num {
  return s === undefined || /^[xX*]$/.test(s) ? undefined : Number(s);
}

function parsePartial(text: string): Partial3 | undefined {
  const m = PARTIAL.exec(text);
  if (!m) return undefined;
  const major = num(m[1]);
  const minor = num(m[2]);
  const patch = num(m[3]);
  // An x in front of a number ("x.1.2") is not a range.
  if (major === undefined && (minor !== undefined || patch !== undefined)) return undefined;
  if (minor === undefined && patch !== undefined) return undefined;
  return { major, minor, patch };
}

function cmp(a: Triple, b: Triple): number {
  for (let i = 0; i < 3; i++) {
    const d = (a[i] as number) - (b[i] as number);
    if (d !== 0) return d;
  }
  return 0;
}

/** The bounds of one comparator as [lowInclusive, highExclusive]; undefined means open. */
function bounds(op: string, p: Partial3): [Triple | undefined, Triple | undefined] {
  const { major, minor, patch } = p;
  if (major === undefined) return [undefined, undefined];
  const low: Triple = [major, minor ?? 0, patch ?? 0];
  const nextMajor: Triple = [major + 1, 0, 0];
  const nextMinor: Triple = [major, (minor ?? 0) + 1, 0];
  const nextPatch: Triple = [major, minor ?? 0, (patch ?? 0) + 1];
  // The next step up at the precision that was written: 1 -> 2.0.0, 1.2 -> 1.3.0, 1.2.3 -> 1.2.4.
  const step = minor === undefined ? nextMajor : patch === undefined ? nextMinor : nextPatch;
  switch (op) {
    case "^":
      if (major > 0 || minor === undefined) return [low, nextMajor];
      if (minor > 0 || patch === undefined) return [low, nextMinor];
      return [low, nextPatch];
    case "~":
      return [low, minor === undefined ? nextMajor : nextMinor];
    case ">=":
      return [low, undefined];
    case ">":
      return [step, undefined];
    case "<":
      return [undefined, low];
    case "<=":
      return [undefined, step];
    default:
      return [low, step];
  }
}

function parseComparators(set: string): Array<[string, Partial3]> | undefined {
  const text = set.trim();
  if (text === "") return undefined;
  // Allow "^ 1.2.3" and ">= 1.2.3" by gluing a lone operator to the next token.
  const tokens = text.split(/\s+/);
  const out: Array<[string, Partial3]> = [];
  for (let i = 0; i < tokens.length; i++) {
    let token = tokens[i] as string;
    if (/^(\^|~|>=|<=|>|<|=)$/.test(token)) {
      i++;
      if (tokens[i] === undefined) return undefined;
      token += tokens[i];
    }
    const m = OPERATOR.exec(token);
    const partial = parsePartial(m?.[2] ?? "");
    if (!m || !partial) return undefined;
    out.push([m[1] ?? "", partial]);
  }
  return out;
}

/** Whether `range` is a semver range: exact, `^`, `~`, comparators, x-ranges, `||`. */
export function isValidRange(range: string): boolean {
  const sets = range.split("||");
  return sets.every((s) => parseComparators(s) !== undefined);
}

function parseVersion(version: string): { triple: Triple; pre: string | undefined } | undefined {
  const m = VERSION.exec(version.trim());
  if (!m) return undefined;
  return { triple: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] };
}

/**
 * Whether `version` lies in `range`. A prerelease version (one with a `-` suffix) satisfies
 * only a range that names exactly that version; this keeps the rules short.
 */
export function satisfies(version: string, range: string): boolean {
  const v = parseVersion(version);
  if (!v) return false;
  if (v.pre !== undefined) {
    return range.split("||").some((s) => s.trim().replace(/^=\s*v?/, "") === version.trim());
  }
  return range.split("||").some((set) => {
    const comparators = parseComparators(set);
    if (!comparators) return false;
    return comparators.every(([op, p]) => {
      const [low, high] = bounds(op, p);
      return (
        (low === undefined || cmp(v.triple, low) >= 0) &&
        (high === undefined || cmp(v.triple, high) < 0)
      );
    });
  });
}

/**
 * Orders two versions: negative when `a` is older, positive when newer, 0 when equal. A
 * prerelease is older than its release. Undefined when either is not a version.
 */
export function compareVersions(a: string, b: string): number | undefined {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return undefined;
  const byTriple = cmp(va.triple, vb.triple);
  if (byTriple !== 0 || va.pre === vb.pre) return byTriple;
  if (va.pre === undefined) return 1;
  if (vb.pre === undefined) return -1;
  return va.pre < vb.pre ? -1 : 1;
}

/** The highest of `versions` that satisfies `range`. */
export function maxSatisfying(versions: string[], range: string): string | undefined {
  let best: string | undefined;
  let bestTriple: Triple | undefined;
  for (const version of versions) {
    if (!satisfies(version, range)) continue;
    const parsed = parseVersion(version);
    if (parsed && (!bestTriple || cmp(parsed.triple, bestTriple) > 0)) {
      best = version;
      bestTriple = parsed.triple;
    }
  }
  return best;
}

/** A full commit id, as a git ref. */
export const GIT_SHA = /^[0-9a-f]{40}$/;

/**
 * What an approval of a git kit is tied to: `git+<url>` for a tag or branch, `git+<url>#<sha>`
 * for a raw commit, so a commit (perhaps a fork's, which hosts serve from the parent's URL)
 * never inherits the repository's approval.
 */
export function gitOrigin(url: string, ref: string): string {
  return GIT_SHA.test(ref) ? `git+${url}#${ref}` : `git+${url}`;
}

function parseGit(spec: string): KitSource {
  const rest = spec.slice("git+".length);
  const hash = rest.lastIndexOf("#");
  const ref = hash === -1 ? "" : rest.slice(hash + 1);
  if (ref === "") {
    throw new Error(`'${spec}' needs a tag or commit after '#', for example '${spec}#v1.0.0'.`);
  }
  return { kind: "git", url: rest.slice(0, hash), ref };
}

function parseFile(spec: string, baseDir: string): KitSource {
  const target = path.resolve(baseDir, spec.slice("file:".length));
  return { kind: /\.tgz$/i.test(target) ? "tgz" : "folder", path: target };
}

/** Reads a source as written in `kits:`; relative `file:` paths resolve against `baseDir`. */
export function parseKitSource(spec: string, baseDir: string): KitSource {
  const text = spec.trim();
  if (text === "user") return { kind: "user" };
  if (text.startsWith("git+")) return parseGit(text);
  if (text.startsWith("file:")) return parseFile(text, baseDir);
  if (!isValidRange(text)) {
    throw new Error(
      `'${spec}' is not a version range (such as ^1.2.0), a 'git+<url>#<tag>' or a 'file:<path>'.`,
    );
  }
  return { kind: "npm", range: text };
}

/** A bare package name, scoped or not. */
const PACKAGE_NAME = /^(@[^/@\s]+\/[^/@\s]+|[^/@\s]+)$/;

/**
 * The argument of `druck kit add`. A bare package name or `name@range` is from npm (a bare
 * name gets the range `*`, which the caller narrows once it knows the latest version);
 * `user:<name>` references the user-wide kit of that name; everything else is a source whose
 * name is read from the kit later.
 */
export function parseAddSpec(arg: string, baseDir: string): { name?: string; source: KitSource } {
  const text = arg.trim();
  if (text.startsWith("user:")) {
    const name = text.slice("user:".length);
    if (!PACKAGE_NAME.test(name)) {
      throw new Error(
        `'${arg}' needs a package name after 'user:', for example 'user:@acme/x-kit'.`,
      );
    }
    return { name, source: { kind: "user" } };
  }
  if (text.startsWith("git+") || text.startsWith("file:")) {
    return { source: parseKitSource(text, baseDir) };
  }
  const resolved = path.resolve(baseDir, text);
  if (/\.tgz$/i.test(text)) return { source: { kind: "tgz", path: resolved } };
  try {
    if (fs.statSync(resolved).isDirectory()) return { source: { kind: "folder", path: resolved } };
  } catch {
    // Not a path on disk: a package name.
  }
  const m = /^(@[^/@\s]+\/[^/@\s]+|[^/@\s]+)(?:@(.+))?$/.exec(text);
  if (!m) throw new Error(`'${arg}' is not a package name, git URL, .tgz file or folder.`);
  const range = m[2] ?? "*";
  if (!isValidRange(range)) {
    throw new Error(`'${range}' in '${arg}' is not a version range.`);
  }
  return { name: m[1] as string, source: { kind: "npm", range } };
}

function shortNames(name: string): string[] {
  const base = name.slice(name.lastIndexOf("/") + 1);
  return [base, base.replace(/-kit$/, "")];
}

const ALIAS = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Reads the value of a `kits:` key; `file` names the file in errors. */
export function parseKitDeclarations(raw: unknown, file: string): KitDeclaration[] {
  if (raw === undefined || raw === null) return [];
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${file}: 'kits' must be a map from kit name to source.`);
  }
  const baseDir = path.dirname(file);
  const out: KitDeclaration[] = [];
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    const where = `${file}: kit '${name}'`;
    let spec: unknown = value;
    let alias: string | undefined;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const map = value as Record<string, unknown>;
      for (const key of Object.keys(map)) {
        if (key !== "source" && key !== "alias") {
          throw new Error(`${where}: unknown key '${key}'. Allowed: 'source', 'alias'.`);
        }
      }
      spec = map.source;
      if (map.alias !== undefined) {
        if (typeof map.alias !== "string" || !ALIAS.test(map.alias)) {
          throw new Error(`${where}: 'alias' must be a short name of letters, digits, '-' or '_'.`);
        }
        alias = map.alias;
      }
    }
    if (typeof spec !== "string") {
      throw new Error(
        `${where}: the source must be a text such as "^1.2.0", or a map with 'source'.`,
      );
    }
    let source: KitSource;
    try {
      source = parseKitSource(spec, baseDir);
    } catch (err) {
      throw new Error(`${where}: ${err instanceof Error ? err.message : String(err)}`);
    }
    out.push({ name, source, spec, ...(alias !== undefined ? { alias } : {}) });
  }
  const taken = new Map<string, string>();
  for (const kit of out) for (const s of shortNames(kit.name)) taken.set(s, kit.name);
  const seen = new Map<string, string>();
  for (const kit of out) {
    if (kit.alias === undefined) continue;
    const other = seen.get(kit.alias) ?? taken.get(kit.alias);
    if (other !== undefined && other !== kit.name) {
      throw new Error(
        `${file}: alias '${kit.alias}' of '${kit.name}' is already used by '${other}'.`,
      );
    }
    seen.set(kit.alias, kit.name);
  }
  return out;
}
