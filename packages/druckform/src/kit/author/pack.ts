import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createSync } from "tar";
import { checkKit } from "../install/check.js";
import { linkStaysInside, unpackKit } from "../install/unpack.js";
import { kitCheck } from "./check.js";
import { checkBundledSkill, dependsOnDruckform, readPluginJson, syncPlugin } from "./plugin.js";

/** What npm never publishes, wherever it is. */
const NEVER_PUBLISHED = new Set([
  ".git",
  ".svn",
  ".hg",
  "CVS",
  "node_modules",
  ".DS_Store",
  ".npmrc",
  "npm-debug.log",
  "package-lock.json",
]);

/** What npm always publishes from the package's root. */
const ALWAYS_PUBLISHED = /^(?:readme|license|licence)(?:\..*)?$/i;

const GLOB_CHARS = /[*?[\]{}!]/;

/** Every entry of the packed archive gets this time, so packing twice gives the same entries. */
const FIXED_MTIME = new Date("1985-10-26T08:15:00Z");

interface PackageJson {
  name?: string;
  version?: string;
  files?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  bundleDependencies?: unknown;
  bundledDependencies?: unknown;
  [key: string]: unknown;
}

function exists(p: string): boolean {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function readPackage(dir: string): PackageJson {
  return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as PackageJson;
}

/**
 * Copies `src` to `dest`: folders, files and symlinks (as links). `skip` gets the POSIX path
 * relative to `src` and leaves out what it returns true for.
 */
function copyTree(src: string, dest: string, skip: (rel: string) => boolean, rel = ""): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
    if (skip(childRel)) continue;
    copyEntry(path.join(src, entry.name), path.join(dest, entry.name), skip, childRel);
  }
}

function copyEntry(src: string, dest: string, skip: (rel: string) => boolean, rel: string): void {
  const st = fs.lstatSync(src);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(src), dest);
  else if (st.isDirectory()) copyTree(src, dest, skip, rel);
  else if (st.isFile()) fs.copyFileSync(src, dest);
}

function neverPublished(rel: string): boolean {
  return NEVER_PUBLISHED.has(path.posix.basename(rel));
}

/**
 * Copies the files npm would publish from `dir` to `stage`: those `files` lists plus README
 * and LICENSE files. package.json is written separately. `.npmignore` and `.gitignore` are not
 * read, so a `files` list is required and negated entries are refused.
 */
function copyPublished(dir: string, stage: string, pkg: PackageJson, output: string): void {
  const skip = (rel: string): boolean =>
    neverPublished(rel) || path.join(dir, ...rel.split("/")) === output;
  const atRoot = fs.readdirSync(dir);
  for (const name of atRoot) {
    if (ALWAYS_PUBLISHED.test(name) && fs.lstatSync(path.join(dir, name)).isFile()) {
      fs.copyFileSync(path.join(dir, name), path.join(stage, name));
    }
  }
  for (const raw of publishedList(dir, pkg)) {
    const entry = raw.replace(/^\.\//, "").replace(/\/+$/, "");
    const matches = GLOB_CHARS.test(entry)
      ? fs.globSync(entry, { cwd: dir })
      : exists(path.join(dir, entry))
        ? [entry]
        : [];
    for (const match of matches) {
      const rel = match.split(path.sep).join("/");
      const resolved = path.resolve(dir, rel);
      if (resolved !== dir && !resolved.startsWith(dir + path.sep)) {
        throw new Error(`'files' lists '${raw}', which lies outside ${dir}.`);
      }
      if (rel === "" || rel === "package.json" || rel.split("/").some(neverPublished)) continue;
      copyEntry(resolved, path.join(stage, ...rel.split("/")), skip, rel);
    }
  }
}

/** The `files` list of package.json; refuses a missing list and negated entries. */
function publishedList(dir: string, pkg: PackageJson): string[] {
  if (pkg.files === undefined) {
    throw new Error('Add a "files" list to package.json so druck kit pack knows what to publish.');
  }
  if (!Array.isArray(pkg.files) || !pkg.files.every((f) => typeof f === "string")) {
    throw new Error(`${path.join(dir, "package.json")}: 'files' must be a list of paths.`);
  }
  const negated = (pkg.files as string[]).find((f) => f.startsWith("!"));
  if (negated !== undefined) {
    throw new Error(
      `druck kit pack does not support negated "files" entries ('${negated}'). List the files to publish instead.`,
    );
  }
  return pkg.files as string[];
}

/** The package a path below `node_modules` belongs to: what follows its last `node_modules`. */
function packageOf(rel: string): string {
  const parts = rel.split("/");
  const after = parts.slice(parts.lastIndexOf("node_modules") + 1);
  return (after[0]?.startsWith("@") ? after.slice(0, 2) : after.slice(0, 1)).join("/");
}

/**
 * Refuses a link in the kit's `node_modules` that leads outside the kit, as npm `file:`
 * dependencies and pnpm workspaces make them. `node_modules/.bin` is skipped, as check does.
 */
function checkLinkedDependencies(dir: string): void {
  const walk = (rel: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const entryRel = `${rel}/${entry.name}`;
      if (entryRel === "node_modules/.bin") continue;
      if (entry.isSymbolicLink()) {
        const abs = path.join(dir, entryRel);
        const target = fs.readlinkSync(abs);
        if (!linkStaysInside(entryRel, target)) {
          const resolved = path.resolve(path.dirname(abs), target);
          throw new Error(
            `Dependency '${packageOf(entryRel)}' is linked from outside the kit (${resolved}). druck kit pack cannot bundle linked or workspace dependencies; install it as a regular dependency.`,
          );
        }
      } else if (entry.isDirectory()) {
        walk(entryRel);
      }
    }
  };
  walk("node_modules");
}

function notInstalled(name: string, dir: string): Error {
  return new Error(
    `Dependency '${name}' is not installed in ${dir}. Run your package manager's install first.`,
  );
}

/**
 * Where a package at the real folder `from` finds `name`, as Node resolves it: in the
 * `node_modules` of `from` and of its ancestors, but only while they lie inside a
 * `node_modules` folder (a pnpm store included), and never above the kit folder.
 */
function lookup(name: string, from: string, kitDir: string): string | undefined {
  let d = from;
  for (;;) {
    if (path.basename(d) !== "node_modules") {
      const candidate = path.join(d, "node_modules", ...name.split("/"));
      if (exists(candidate)) return fs.realpathSync(candidate);
    }
    if (d === kitDir) return undefined;
    const parent = path.dirname(d);
    if (parent === d) return undefined;
    if (parent !== kitDir && !parent.split(path.sep).includes("node_modules")) return undefined;
    d = parent;
  }
}

/** Refuses a dependency folder holding a link that points outside it. */
function checkLinks(name: string, real: string): void {
  const walk = (rel: string): void => {
    for (const entry of fs.readdirSync(path.join(real, rel), { withFileTypes: true })) {
      const entryRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entryRel === "node_modules") continue;
      const abs = path.join(real, entryRel);
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(abs);
        if (!linkStaysInside(entryRel, target)) {
          throw new Error(
            `Dependency '${name}' contains the link '${entryRel}' -> '${target}', which points outside it, so it cannot be packed.`,
          );
        }
      } else if (entry.isDirectory()) {
        walk(entryRel);
      }
    }
  };
  walk("");
}

/**
 * The real folders of the production dependencies `names` and everything they depend on, by
 * package name. pnpm's symlinks are followed to the real folder.
 */
function resolveDependencies(dir: string, names: string[]): Map<string, string> {
  const kitDir = fs.realpathSync(dir);
  const found = new Map<string, string>();
  const queue: { name: string; from: string; optional: boolean }[] = names.map((name) => ({
    name,
    from: kitDir,
    optional: false,
  }));
  for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
    const real = lookup(item.name, item.from, kitDir);
    if (real === undefined) {
      if (item.optional) continue;
      throw notInstalled(item.name, dir);
    }
    const seen = found.get(item.name);
    if (seen !== undefined) {
      if (seen === real) continue;
      throw new Error(
        `The dependencies need two copies of '${item.name}' (${seen} and ${real}); druck kit pack bundles one copy of each package.`,
      );
    }
    checkLinks(item.name, real);
    found.set(item.name, real);
    const pkg = readPackage(real);
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      queue.push({ name: dep, from: real, optional: false });
    }
    for (const dep of Object.keys(pkg.optionalDependencies ?? {})) {
      queue.push({ name: dep, from: real, optional: true });
    }
  }
  return found;
}

/** The archive's entries below `stage`, as tar names them (folders end in `/`), sorted. */
function entryList(stage: string): { names: string[]; files: number } {
  const names: string[] = [];
  let files = 0;
  const walk = (rel: string): void => {
    for (const entry of fs.readdirSync(path.join(stage, rel), { withFileTypes: true })) {
      const entryRel = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        names.push(`${entryRel}/`);
        walk(entryRel);
      } else {
        names.push(entryRel);
        files++;
      }
    }
  };
  names.push("package/");
  walk("package");
  return { names: names.sort(), files };
}

/** Unpacks `file` as `kit add` does and runs its checks. */
async function validatePacked(file: string, name: string): Promise<void> {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kit-pack-check-"));
  try {
    unpackKit(file, target, { npmLayout: true });
    await checkKit(target, name);
  } finally {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

/**
 * Packs a kit folder into a `.tgz` laid out as npm lays out a tarball, with its production
 * dependencies under `node_modules` and listed in `bundleDependencies`. Checks the kit first and
 * the packed file afterwards; on any failure no new file is left behind. With `plugin`, packs
 * `<plugin>/kit` (instead of `dir`) to `<plugin>/kit.tgz` and then brings the plugin's version
 * (and a standalone plugin's copy of druckform's skill) up to date.
 */
export async function kitPack(opts: {
  dir: string;
  out?: string;
  skill?: string;
  plugin?: string;
}): Promise<{ file: string; size: number; files: number }> {
  if (opts.out !== undefined && opts.skill !== undefined) {
    throw new Error("Use --out or --skill, not both.");
  }
  if (opts.plugin !== undefined) {
    if (opts.out !== undefined || opts.skill !== undefined) {
      throw new Error("Use --plugin without --out or --skill.");
    }
    const plugin = path.resolve(opts.plugin);
    // A standalone plugin gets a fresh copy of druckform's skill: refuse before packing anything.
    if (!dependsOnDruckform(readPluginJson(plugin))) checkBundledSkill();
    const result = await kitPack({ dir: path.join(plugin, "kit"), skill: plugin });
    syncPlugin(plugin, readPackage(path.join(plugin, "kit")).version as string);
    return result;
  }
  const dir = path.resolve(opts.dir);
  checkLinkedDependencies(dir);
  const report = await kitCheck({ dir, noRender: true });
  if (report.errors.length > 0) throw new Error(report.errors.join("\n"));
  // Packing bundles every production dependency, so those warnings do not apply.
  for (const w of report.warnings) {
    if (!w.includes("is not in bundleDependencies")) console.error(`! ${w}`);
  }

  const pkg = readPackage(dir);
  publishedList(dir, pkg);
  const name = pkg.name as string;
  if (typeof pkg.version !== "string" || pkg.version === "") {
    throw new Error(`Kit '${name}' has no "version" in its package.json.`);
  }
  const file =
    opts.out !== undefined
      ? path.resolve(opts.out)
      : opts.skill !== undefined
        ? path.join(path.resolve(opts.skill), "kit.tgz")
        : path.join(dir, `${name.replace(/^@[^/]+\//, "")}-${pkg.version}.tgz`);

  const deps = Object.keys(pkg.dependencies ?? {});
  const resolved = resolveDependencies(dir, deps);

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kit-pack-"));
  try {
    const root = path.join(stage, "package");
    fs.mkdirSync(root);
    copyPublished(dir, root, pkg, file);
    for (const [dep, real] of resolved) {
      const dest = path.join(root, "node_modules", ...dep.split("/"));
      copyTree(real, dest, (rel) => rel === "node_modules");
    }
    const packed: PackageJson = { ...pkg };
    delete packed.bundledDependencies;
    if (deps.length > 0) packed.bundleDependencies = deps;
    else delete packed.bundleDependencies;
    fs.writeFileSync(path.join(root, "package.json"), `${JSON.stringify(packed, null, 2)}\n`);

    const { names, files } = entryList(stage);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Written next to the output and renamed once it passes, so a failure leaves no half-written
    // file and keeps a previous one (a skill's kit.tgz) as it was.
    const partial = `${file}.${process.pid}.partial`;
    try {
      createSync(
        {
          gzip: true,
          file: partial,
          cwd: stage,
          portable: true,
          noDirRecurse: true,
          mtime: FIXED_MTIME,
        },
        names,
      );
      await validatePacked(partial, name);
      fs.renameSync(partial, file);
    } catch (err) {
      fs.rmSync(partial, { force: true });
      throw err;
    }
    return { file, size: fs.statSync(file).size, files };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/** `druck kit pack [folder]`: prints the path, size and file count; returns the exit code. */
export async function kitPackCommand(opts: {
  dir: string;
  out?: string;
  skill?: string;
  plugin?: string;
}): Promise<number> {
  try {
    const { file, size, files } = await kitPack(opts);
    console.log(`Packed ${file} (${size} bytes, ${files} files).`);
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}
