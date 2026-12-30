import fs from "node:fs";
import path from "node:path";
import { c as createTar } from "tar";
import { integrityOf, storeInCache } from "../../src/kit/install/cache.js";
import { DRUCKFORM_VERSION } from "../../src/kit/install/check.js";
import {
  type LockedKit,
  resolvedFileSource,
  writeLockfile,
} from "../../src/kit/install/lockfile.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import { writeFiles } from "./temp-kit.js";

const [MAJOR, MINOR] = DRUCKFORM_VERSION.split(".");
/** The druckform version a kit lists to be loadable here. */
export const SUPPORTED = `${MAJOR}.${MINOR}`;

/** Cache folders are read-only; this lets a test change or delete them. */
export function makeWritable(p: string): void {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) return;
  fs.chmodSync(p, st.isDirectory() ? 0o755 : 0o644);
  if (st.isDirectory()) for (const name of fs.readdirSync(p)) makeWritable(path.join(p, name));
}

export interface KitOpts {
  alias?: string;
  versions?: string[];
  version?: string;
  /** The kit's `druckform.permissions` in its package.json. */
  permissions?: Record<string, unknown>;
  /** The kit's `druckform.latex` in its package.json. */
  latex?: string[];
}

export function kitPackageJson(name: string, opts: KitOpts = {}): string {
  const druckform = {
    versions: opts.versions ?? [SUPPORTED],
    ...(opts.permissions ? { permissions: opts.permissions } : {}),
    ...(opts.latex ? { latex: opts.latex } : {}),
  };
  return JSON.stringify({ name, version: opts.version ?? "1.0.0", druckform });
}

/**
 * A project in `proj` whose `kits:` and lockfile list installed kits, as `druck kit add` leaves
 * them. `declared` holds the `kits:` lines, `locked` the lockfile entries; `writeProject` writes
 * both after a test changes them. `extra` goes into druckform.yaml before `kits:`.
 */
export function installedKitProject(root: string, proj: string, extra = "") {
  const locked = new Map<string, LockedKit>();
  const declared: string[] = [];

  function writeProject(): void {
    fs.writeFileSync(
      path.join(proj, "druckform.yaml"),
      `# my project\ntemplate: base\n${extra}kits:\n${declared.join("\n")}\n`,
    );
    writeLockfile(path.join(proj, "druckform.lock"), locked);
  }

  /** Packs a kit into `<proj>/vendor`, stores it in the cache and lists it in the project. */
  function installTgz(
    name: string,
    files: Record<string, string>,
    opts: KitOpts = {},
  ): { tgz: string; dir: string } {
    const version = opts.version ?? "1.0.0";
    const stage = path.join(root, "stage", name.replace("/", "_"));
    writeFiles(path.join(stage, "package"), {
      "package.json": kitPackageJson(name, opts),
      ...files,
    });
    const tgz = path.join(proj, "vendor", `${name.replace(/[@/]/g, "_")}-${version}.tgz`);
    fs.mkdirSync(path.dirname(tgz), { recursive: true });
    createTar({ gzip: true, file: tgz, cwd: stage, sync: true, portable: true }, ["package"]);
    const integrity = integrityOf(tgz);
    const dir = storeInCache(tgz, name, version, integrity, true, `file:${fs.realpathSync(tgz)}`);
    const spec = `file:./vendor/${path.basename(tgz)}`;
    declared.push(
      opts.alias === undefined
        ? `  "${name}": "${spec}"`
        : `  "${name}": { source: "${spec}", alias: ${opts.alias} }`,
    );
    locked.set(name, {
      name,
      version,
      resolved: resolvedFileSource("tgz", tgz, proj),
      integrity,
      permissions: NO_PERMISSIONS,
    });
    writeProject();
    return { tgz, dir };
  }

  /** Lists a folder kit (used in place) in the project. */
  function installFolder(name: string, files: Record<string, string>, opts: KitOpts = {}): string {
    const dir = path.join(root, "draft-kit");
    writeFiles(dir, { "package.json": kitPackageJson(name, opts), ...files });
    declared.push(`  "${name}": "file:../draft-kit"`);
    locked.set(name, {
      name,
      resolved: resolvedFileSource("folder", dir, proj),
      permissions: NO_PERMISSIONS,
    });
    writeProject();
    return dir;
  }

  return { locked, declared, writeProject, installTgz, installFolder };
}
