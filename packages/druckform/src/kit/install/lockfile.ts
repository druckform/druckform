import fs from "node:fs";
import path from "node:path";
import { dump } from "js-yaml";
import { loadYaml } from "../../parse/yaml.js";
import { type Permissions, parsePermissions } from "../../sandbox/permissions.js";
import { GIT_SHA, type KitDeclaration, satisfies } from "./sources.js";

export interface LockedKit {
  name: string;
  /** Absent for folder kits. */
  version?: string;
  /** `user` for a reference to the user-wide list, which pins nothing. */
  resolved: string;
  /** Only for npm kits. */
  registry?: string;
  /** The declared tag or commit, for git kits. */
  ref?: string;
  /** Absent for folder kits. */
  integrity?: string;
  permissions: Permissions;
}

const LOCKFILE_VERSION = 1;

/** The lockfile that belongs to a kit list: next to `druckform.yaml`, or `kits.lock` for `kits.yaml`. */
export function lockfileOf(kitsFile: string): string {
  const dir = path.dirname(kitsFile);
  return path.join(
    dir,
    path.basename(kitsFile) === "druckform.yaml" ? "druckform.lock" : "kits.lock",
  );
}

function optionalString(
  value: unknown,
  key: string,
  name: string,
  file: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value === "") {
    throw new Error(`${file}: kit '${name}': '${key}' must be a text.`);
  }
  return value;
}

/** Reads a lockfile; an empty map when the file is missing. */
export function readLockfile(file: string): Map<string, LockedKit> {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return new Map();
    throw new Error(`${file} cannot be read: ${err instanceof Error ? err.message : String(err)}`);
  }
  const raw = loadYaml(text);
  if (raw === undefined || raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${file}: expected a map with 'lockfileVersion' and 'kits'.`);
  }
  const top = raw as Record<string, unknown>;
  if (top.lockfileVersion !== LOCKFILE_VERSION) {
    throw new Error(
      `${file}: lockfileVersion ${String(top.lockfileVersion)} is not supported (expected ${LOCKFILE_VERSION}).`,
    );
  }
  const result = new Map<string, LockedKit>();
  const kits = top.kits;
  if (kits === undefined || kits === null) return result;
  if (typeof kits !== "object" || Array.isArray(kits)) {
    throw new Error(`${file}: 'kits' must be a map.`);
  }
  for (const [name, entry] of Object.entries(kits)) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`${file}: kit '${name}' must be a map.`);
    }
    const e = entry as Record<string, unknown>;
    const resolved = optionalString(e.resolved, "resolved", name, file);
    if (resolved === undefined) throw new Error(`${file}: kit '${name}' needs 'resolved'.`);
    const locked: LockedKit = {
      name,
      resolved,
      permissions: parsePermissions(e.permissions, `${file}: kit '${name}'`),
    };
    const version = optionalString(
      e.version === undefined ? undefined : String(e.version),
      "version",
      name,
      file,
    );
    if (version !== undefined) locked.version = version;
    const registry = optionalString(e.registry, "registry", name, file);
    if (registry !== undefined) locked.registry = registry;
    const ref = optionalString(e.ref === undefined ? undefined : String(e.ref), "ref", name, file);
    if (ref !== undefined) locked.ref = ref;
    const integrity = optionalString(e.integrity, "integrity", name, file);
    if (integrity !== undefined) locked.integrity = integrity;
    result.set(name, locked);
  }
  return result;
}

/** Only the keys that grant something; `{}` when nothing. Reads back the same. */
function permissionsOut(p: Permissions): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (p.network) out.network = true;
  if (p.readProject) out.readProject = true;
  if (p.writeProject) out.writeProject = true;
  if (p.programs) out.programs = true;
  if (p.env.length > 0) out.env = [...p.env];
  return out;
}

/** Writes the lockfile, kits sorted by name. */
export function writeLockfile(file: string, kits: Map<string, LockedKit>): void {
  const out: Record<string, unknown> = {};
  for (const name of [...kits.keys()].sort()) {
    const k = kits.get(name) as LockedKit;
    if (k.resolved === "user") {
      // A reference to the user-wide list pins nothing.
      out[name] = { resolved: "user" };
      continue;
    }
    const entry: Record<string, unknown> = {};
    if (k.version !== undefined) entry.version = k.version;
    entry.resolved = k.resolved;
    if (k.registry !== undefined) entry.registry = k.registry;
    if (k.ref !== undefined) entry.ref = k.ref;
    if (k.integrity !== undefined) entry.integrity = k.integrity;
    entry.permissions = permissionsOut(k.permissions);
    out[name] = entry;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    dump({ lockfileVersion: LOCKFILE_VERSION, kits: out }, { lineWidth: -1 }),
    "utf8",
  );
}

function realOr(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * The `resolved` text for a `.tgz` or folder kit: `file:` plus the path relative to the
 * lockfile's folder, with `/` separators, so a committed lockfile works on every machine.
 */
export function resolvedFileSource(
  _kind: "tgz" | "folder",
  absPath: string,
  lockDir: string,
): string {
  const rel = path.relative(realOr(path.resolve(lockDir)), realOr(path.resolve(absPath)));
  return `file:${rel.split(path.sep).join("/")}`;
}

/** Whether a locked entry still answers a declaration, so `install` can use it as is. */
export function lockMatches(decl: KitDeclaration, locked: LockedKit, lockDir: string): boolean {
  const s = decl.source;
  switch (s.kind) {
    case "user":
      return locked.resolved === "user";
    case "npm":
      return locked.version !== undefined && satisfies(locked.version, s.range);
    case "git":
      // A raw commit must be locked as exactly that commit.
      return GIT_SHA.test(s.ref)
        ? locked.resolved === `git+${s.url}#${s.ref}` && locked.ref === s.ref
        : locked.resolved.startsWith(`git+${s.url}#`) && locked.ref === s.ref;
    default: {
      if (!locked.resolved.startsWith("file:")) return false;
      const lockedPath = path.resolve(lockDir, locked.resolved.slice("file:".length));
      return realOr(lockedPath) === realOr(s.path);
    }
  }
}
