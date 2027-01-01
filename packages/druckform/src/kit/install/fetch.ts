import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { integrityOf } from "./cache.js";
import type { LockedKit } from "./lockfile.js";
import { realPathOf } from "./real-path.js";
import { GIT_SHA, gitOrigin, type KitSource, maxSatisfying, satisfies } from "./sources.js";
import { keptTarball } from "./tarballs.js";

const run = promisify(execFile);

/** A kit fetched to this machine, not yet checked or cached. */
export interface Fetched {
  kind: KitSource["kind"];
  /**
   * npm, git and tgz kits: a packed file in a temp folder (git kits: an uncompressed tar);
   * remove it with `cleanupFetched`.
   */
  tgz?: string;
  /** Folder kits: the real path of the folder. */
  folder?: string;
  /** Whether the files sit below `package/`, as in an npm tarball. */
  npmLayout: boolean;
  /** `npm:<name>@<version>`, `git+<url>#<sha>`, or `file:<absolute real path>`. */
  resolved: string;
  /** npm kits: the version fetched. */
  version?: string;
  /** npm kits: the registry URL, ending in `/`. */
  registry?: string;
  /** git kits: the declared tag, branch or commit. */
  ref?: string;
  /**
   * What an approval is tied to: registry URL, `git+<url>` (`git+<url>#<sha>` for a raw
   * commit), or `file:<real path>`.
   */
  origin: string;
}

export interface FetchOptions {
  /** The folder git runs in. npm runs in an empty temp folder instead. */
  cwd: string;
  /** Fetch exactly what the lockfile recorded and check its checksum. */
  locked?: LockedKit;
  /**
   * TEST ONLY: packs this spec (such as a local folder) instead of `<name>@<version>` from the
   * registry, and skips `npm view`. Never set it outside tests.
   */
  npmSpecOverride?: string;
  /** The folder temp files are made in; defaults to `os.tmpdir()`. */
  tmpRoot?: string;
  /** The project folder whose `.npmrc` gives registries; omitted for the user-wide list. */
  npmrcDir?: string;
  /** TEST ONLY: called with the arguments and folder of every npm run, before it runs. */
  onNpm?: (args: string[], cwd: string) => void;
}

export class FetchError extends Error {
  /** The failing tool's own error text (its stderr), when a tool run failed. */
  readonly detail: string | undefined;
  constructor(message: string, detail?: string) {
    super(message);
    this.name = "FetchError";
    this.detail = detail;
  }
}

const TEMP_PREFIX = "druckform-kit-";
const SHA = GIT_SHA;
/** npm's package-name rules: lowercase, URL-safe, optional scope, no leading `.` or `_`. */
const NPM_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
/** An exact semver version, nothing npm could read as another kind of spec. */
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** Throws unless `name` is a valid npm package name. */
export function checkNpmName(name: string): void {
  if (name.length > 214 || name.startsWith("-") || !NPM_NAME.test(name)) {
    throw new FetchError(`'${name}' is not a valid npm package name.`);
  }
}

/** Throws unless `version` is an exact version such as 1.2.3. */
function checkVersion(name: string, version: string, where: string): void {
  if (!EXACT_VERSION.test(version)) {
    throw new FetchError(`Kit '${name}': '${version}' ${where} is not an exact version.`);
  }
}

const MISSING_TOOL: Record<"npm" | "git", string> = {
  npm: "npm is needed to install kits from npm. Install Node.js with npm.",
  git: "git is needed to install kits from git. Install git.",
};

function describeSource(source: KitSource): string {
  switch (source.kind) {
    case "npm":
      return source.range;
    case "git":
      return `git+${source.url}#${source.ref}`;
    case "user":
      return "user";
    default:
      return `file:${source.path}`;
  }
}

function errorText(err: unknown): string {
  const e = err as { stderr?: unknown; message?: unknown };
  const stderr = typeof e.stderr === "string" ? e.stderr.trim() : "";
  if (stderr !== "") return stderr;
  return err instanceof Error ? err.message : String(err);
}

/**
 * The `GIT_SSH_COMMAND` to set so ssh fails rather than asks for a password or host key, or
 * undefined when the user already chose an ssh command (`GIT_SSH_COMMAND`, `GIT_SSH` or
 * `core.sshCommand`), which must be kept.
 */
export function batchSshCommand(
  env: NodeJS.ProcessEnv,
  configuredSshCommand: string | undefined,
): string | undefined {
  const set = (v: string | undefined): boolean => v !== undefined && v.trim() !== "";
  if (set(env.GIT_SSH_COMMAND) || set(env.GIT_SSH) || set(configuredSshCommand)) return undefined;
  return "ssh -o BatchMode=yes";
}

/** The user's `core.sshCommand`, or undefined when unset (git exits non-zero). */
async function configuredSshCommand(cwd: string): Promise<string | undefined> {
  try {
    const { stdout } = await run("git", ["config", "--get", "core.sshCommand"], {
      cwd,
      env: process.env,
      encoding: "utf8",
    });
    return stdout.trim() || undefined;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT" && fs.existsSync(cwd)) {
      throw new FetchError(MISSING_TOOL.git);
    }
    return undefined;
  }
}

/** Runs `tool` without a shell; a failure becomes a FetchError naming the kit and the step. */
async function exec(
  tool: "npm" | "git",
  args: string[],
  cwd: string,
  label: string,
  what: string,
  extraEnv: NodeJS.ProcessEnv = {},
): Promise<string> {
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", ...extraEnv };
    // The ext:: transport runs any command; never allow it.
    const fullArgs = tool === "git" ? ["-c", "protocol.ext.allow=never", ...args] : args;
    const { stdout } = await run(tool, fullArgs, {
      cwd,
      env,
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8",
    });
    return stdout;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT" && fs.existsSync(cwd)) {
      throw new FetchError(MISSING_TOOL[tool]);
    }
    const detail = errorText(err);
    throw new FetchError(`Kit '${label}': ${what} failed: ${detail}`, detail);
  }
}

function makeTemp(root: string = os.tmpdir()): string {
  return fs.mkdtempSync(path.join(root, TEMP_PREFIX));
}

/** Removes a folder made by `makeTemp`; anything else is left alone. */
function removeTemp(dir: string): void {
  if (path.isAbsolute(dir) && path.basename(dir).startsWith(TEMP_PREFIX)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Removes the temp folder of a fetched `.tgz`; nothing to do for folder kits. */
export function cleanupFetched(f: Fetched): void {
  if (f.tgz !== undefined) removeTemp(path.dirname(f.tgz));
}

/** The origin an approval is tied to (the same as `f.origin`). */
export function originOf(f: Fetched): string {
  return f.origin;
}

/** What a git ref names: a tag, a branch or a raw commit, and its commit. */
export interface GitTarget {
  kind: "tag" | "branch" | "commit";
  sha: string;
}

/** The tag and branch names `ref` may stand for: short names, or `refs/tags/…`/`refs/heads/…`. */
function refNames(ref: string): { tag?: string; branch?: string } {
  if (ref.startsWith("refs/tags/")) return { tag: ref.slice("refs/tags/".length) };
  if (ref.startsWith("refs/heads/")) return { branch: ref.slice("refs/heads/".length) };
  // Pull-request, merge-request and other refs name commits anyone can push (forks).
  if (ref.startsWith("refs/")) return {};
  return { tag: ref, branch: ref };
}

/**
 * The tag or branch `ls-remote` output names for `ref`: the peeled commit of an annotated tag
 * first, then a tag, then a branch. Any other ref (such as `refs/pull/1/head`) is undefined.
 */
export function pickLsRemoteSha(output: string, ref: string): GitTarget | undefined {
  const refs = new Map<string, string>();
  for (const line of output.split("\n")) {
    const [sha, name] = line.trim().split(/\s+/);
    if (sha && name && SHA.test(sha)) refs.set(name, sha);
  }
  const { tag, branch } = refNames(ref);
  const order: [string, GitTarget["kind"]][] = [];
  if (tag !== undefined && tag !== "") {
    order.push([`refs/tags/${tag}^{}`, "tag"], [`refs/tags/${tag}`, "tag"]);
  }
  if (branch !== undefined && branch !== "") order.push([`refs/heads/${branch}`, "branch"]);
  for (const [name, kind] of order) {
    const sha = refs.get(name);
    if (sha !== undefined) return { kind, sha };
  }
  return undefined;
}

/** The highest version in `npm view --json` output (a string or a list) that lies in `range`. */
export function pickNpmVersion(stdout: string, range: string): string | undefined {
  const text = stdout.trim();
  if (text === "") return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  const list = (Array.isArray(parsed) ? parsed : [parsed]).filter(
    (v): v is string => typeof v === "string",
  );
  const best = maxSatisfying(list, range);
  return best !== undefined && satisfies(best, range) ? best : undefined;
}

function withSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

/**
 * The registry settings of a project's `.npmrc`: only `registry` and `@<scope>:registry`, read
 * literally. Every other setting (cache, offline, proxy, TLS) is the user's alone, so a
 * project cannot serve its own tarball under a registry's origin.
 */
export function npmrcRegistries(text: string, file: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
    // Keys below a [section] are not top-level settings.
    if (line.startsWith("[")) break;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (key !== "registry" && !/^@[a-z0-9~][a-z0-9._~-]*:registry$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    if (value.includes("${")) {
      throw new FetchError(
        `${file}: '${key}=${value}' uses an environment variable; druckform reads a project's registry literally. Write the URL, or set it in your own ~/.npmrc.`,
      );
    }
    if (!/^https?:\/\//i.test(value)) {
      throw new FetchError(`${file}: '${key}=${value}' is not an http or https URL.`);
    }
    result.set(key, value);
  }
  return result;
}

function projectRegistries(dir: string | undefined): Map<string, string> {
  if (dir === undefined) return new Map();
  const file = path.join(dir, ".npmrc");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return new Map();
  }
  return npmrcRegistries(text, file);
}

/**
 * Runs npm in `emptyDir`, a fresh temp folder, so only the user's own npm config applies,
 * never a project's.
 */
function npmIn(
  emptyDir: string,
  opts: FetchOptions,
): (args: string[], label: string, what: string) => Promise<string> {
  return (args, label, what) => {
    const full = [...args, "--no-update-notifier"];
    opts.onNpm?.(full, emptyDir);
    return exec("npm", full, emptyDir, label, what);
  };
}

/** The registry for `name`: the project's `.npmrc` first, then the user's npm config. */
async function npmRegistry(name: string, opts: FetchOptions, emptyDir: string): Promise<string> {
  const project = projectRegistries(opts.npmrcDir);
  const npm = npmIn(emptyDir, opts);
  const userSetting = async (key: string): Promise<string | undefined> => {
    const value = (
      await npm(["config", "get", key], name, "reading the npm registry setting")
    ).trim();
    return value === "" || value === "undefined" ? undefined : value;
  };
  if (name.startsWith("@")) {
    const key = `${name.slice(0, name.indexOf("/"))}:registry`;
    const scoped = project.get(key) ?? (await userSetting(key));
    if (scoped !== undefined) return withSlash(scoped);
  }
  const registry = project.get("registry") ?? (await userSetting("registry"));
  if (registry === undefined) throw new FetchError(`Kit '${name}': npm names no registry.`);
  return withSlash(registry);
}

/** `--registry` plus, for a scoped name, the scope's registry, so npm cannot pick another one. */
function registryArgs(name: string, registry: string): string[] {
  const args = ["--registry", registry];
  if (name.startsWith("@")) args.push(`--${name.slice(0, name.indexOf("/"))}:registry=${registry}`);
  return args;
}

function parsePack(stdout: string): { filename?: string; name?: string; version?: string } {
  const text = stdout.trim();
  const start = text.indexOf("[");
  try {
    const parsed = JSON.parse(start === -1 ? text : text.slice(start)) as unknown;
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    if (first && typeof first === "object") {
      const o = first as Record<string, unknown>;
      return {
        ...(typeof o.filename === "string" ? { filename: o.filename } : {}),
        ...(typeof o.name === "string" ? { name: o.name } : {}),
        ...(typeof o.version === "string" ? { version: o.version } : {}),
      };
    }
  } catch {
    // Fall through: the caller finds the file in the folder.
  }
  return {};
}

/** The versions of an npm package and its `latest` dist-tag. */
export interface NpmVersions {
  versions: string[];
  latest?: string;
}

/** Reads the output of `npm view <name> versions dist-tags --json`. */
export function parseNpmView(stdout: string): NpmVersions {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    return { versions: [] };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { versions: [] };
  }
  const o = parsed as Record<string, unknown>;
  // npm prints a lone version as a text, several as a list.
  const raw = Array.isArray(o.versions) ? o.versions : [o.versions];
  const versions = raw.filter((v): v is string => typeof v === "string");
  const tags = o["dist-tags"];
  const latest =
    tags !== null && typeof tags === "object"
      ? (tags as Record<string, unknown>).latest
      : undefined;
  return { versions, ...(typeof latest === "string" ? { latest } : {}) };
}

/**
 * The versions of `name` on its registry (`registry`, else the one `.npmrc` gives), through
 * `npm view` from an empty temp folder with an explicit registry, as `fetchKit` reaches npm.
 */
export async function npmVersions(
  name: string,
  opts: Pick<FetchOptions, "cwd" | "npmrcDir" | "tmpRoot" | "onNpm"> & { registry?: string },
): Promise<NpmVersions> {
  checkNpmName(name);
  const tmp = makeTemp(opts.tmpRoot);
  try {
    const registry =
      opts.registry !== undefined ? withSlash(opts.registry) : await npmRegistry(name, opts, tmp);
    const out = await npmIn(tmp, opts)(
      ["view", name, "versions", "dist-tags", "--json", ...registryArgs(name, registry)],
      name,
      `looking up the versions of '${name}' in ${registry}`,
    );
    return parseNpmView(out);
  } finally {
    removeTemp(tmp);
  }
}

async function fetchNpm(
  name: string,
  range: string,
  opts: FetchOptions,
  tmp: string,
): Promise<Fetched> {
  const { locked } = opts;
  // `tmp` is empty until npm packs into it: npm runs there, away from any project config.
  const npm = npmIn(tmp, opts);
  const registry = locked?.registry
    ? withSlash(locked.registry)
    : await npmRegistry(name, opts, tmp);
  const extra = registryArgs(name, registry);
  let spec: string;
  let version: string | undefined;
  if (opts.npmSpecOverride !== undefined) {
    spec = opts.npmSpecOverride;
  } else {
    if (locked?.version !== undefined) {
      version = locked.version;
      checkVersion(name, version, "in the lockfile");
    } else {
      const out = await npm(
        ["view", `${name}@${range}`, "version", "--json", ...extra],
        name,
        `looking up '${name}@${range}' in ${registry}`,
      );
      version = pickNpmVersion(out, range);
      if (version === undefined) {
        throw new FetchError(`Kit '${name}': ${registry} has no version matching '${range}'.`);
      }
      checkVersion(name, version, `from ${registry}`);
    }
    spec = `${name}@${version}`;
  }
  const out = await npm(
    ["pack", spec, "--ignore-scripts", "--json", "--pack-destination", tmp, ...extra],
    name,
    `downloading '${spec}'`,
  );
  const packed = parsePack(out);
  const tgzName =
    packed.filename !== undefined && fs.existsSync(path.join(tmp, path.basename(packed.filename)))
      ? path.basename(packed.filename)
      : fs.readdirSync(tmp).find((f) => f.endsWith(".tgz"));
  if (tgzName === undefined) {
    throw new FetchError(`Kit '${name}': npm pack of '${spec}' wrote no .tgz file.`);
  }
  version ??= packed.version;
  if (version === undefined) {
    throw new FetchError(`Kit '${name}': npm pack of '${spec}' reported no version.`);
  }
  checkVersion(name, version, "from npm pack");
  if (packed.name !== name) {
    throw new FetchError(
      `Kit '${name}': asked npm for '${name}', but it packed '${packed.name ?? "a package without a name"}'.`,
    );
  }
  if (packed.version !== undefined && packed.version !== version) {
    throw new FetchError(
      `Kit '${name}': asked npm for version ${version}, but it packed ${packed.version}.`,
    );
  }
  return {
    kind: "npm",
    tgz: path.join(tmp, tgzName),
    npmLayout: true,
    resolved: `npm:${name}@${version}`,
    version,
    registry,
    origin: registry,
  };
}

function lockedSha(locked: LockedKit, label: string): string {
  const sha = locked.resolved.slice(locked.resolved.lastIndexOf("#") + 1);
  if (!SHA.test(sha)) {
    throw new FetchError(
      `Kit '${label}': the lockfile entry '${locked.resolved}' names no commit. Run 'druck kit install' after removing it from the lockfile.`,
    );
  }
  return sha;
}

async function gitEnvFor(cwd: string): Promise<NodeJS.ProcessEnv> {
  const ssh = batchSshCommand(process.env, await configuredSshCommand(cwd));
  return ssh === undefined ? {} : { GIT_SSH_COMMAND: ssh };
}

function checkGitSource(label: string, url: string, ref: string): void {
  if (url.startsWith("-") || ref.startsWith("-")) {
    throw new FetchError(`Kit '${label}': 'git+${url}#${ref}' is not a valid git source.`);
  }
}

/** Every tag and branch of a git repository, as `git ls-remote --tags --heads` prints them. */
export async function lsRemoteRefs(
  label: string,
  url: string,
  ref: string,
  cwd: string,
): Promise<string> {
  checkGitSource(label, url, ref);
  return exec(
    "git",
    ["ls-remote", "--tags", "--heads", "--", url],
    cwd,
    label,
    `listing the tags and branches of ${url}`,
    await gitEnvFor(cwd),
  );
}

/**
 * Resolves a declared git ref: a full commit as is, otherwise a tag or branch through
 * `git ls-remote`. Any other ref, such as a pull-request ref, is refused.
 */
export async function resolveGitRef(
  label: string,
  url: string,
  ref: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<GitTarget> {
  checkGitSource(label, url, ref);
  if (SHA.test(ref)) return { kind: "commit", sha: ref };
  const refused = new FetchError(
    `Kit '${label}': ${url} has no tag or branch '${ref}'. Only tags, branches or a full commit are allowed.`,
  );
  const { tag, branch } = refNames(ref);
  const patterns = [
    ...(tag ? [`refs/tags/${tag}`, `refs/tags/${tag}^{}`] : []),
    ...(branch ? [`refs/heads/${branch}`] : []),
  ];
  if (patterns.length === 0) throw refused;
  const out = await exec(
    "git",
    ["ls-remote", "--", url, ...patterns],
    cwd,
    label,
    `looking up '${ref}' in ${url}`,
    env ?? (await gitEnvFor(cwd)),
  );
  const found = pickLsRemoteSha(out, ref);
  if (found === undefined) throw refused;
  return found;
}

/**
 * Whether a locked git entry still answers its declared ref: "use" it, or "refresh" it when a
 * branch moved on. A tag that names another commit than the lockfile is an error: the lockfile
 * may point an approved name at someone else's commit.
 */
export function checkLockedGit(
  label: string,
  locked: LockedKit,
  ref: string,
  target: GitTarget,
): "use" | "refresh" {
  const pinned = lockedSha(locked, label);
  if (pinned === target.sha) return "use";
  if (target.kind === "branch") return "refresh";
  if (target.kind === "tag") {
    throw new FetchError(
      `Kit '${label}': the lockfile pins ${pinned}, but tag ${ref} is ${target.sha}. Run druck kit add again if the tag was moved on purpose.`,
    );
  }
  throw new FetchError(
    `Kit '${label}': the lockfile pins ${pinned}, but the kit list names commit ${target.sha}.`,
  );
}

async function fetchGit(
  label: string,
  url: string,
  ref: string,
  opts: FetchOptions,
  tmp: string,
): Promise<Fetched> {
  const { cwd, locked } = opts;
  const gitEnv = await gitEnvFor(cwd);
  const target = await resolveGitRef(label, url, ref, cwd, gitEnv);
  // A moved branch is fetched at its new head; the caller records the new commit.
  if (locked !== undefined) checkLockedGit(label, locked, ref, target);
  const sha = target.sha;
  const clone = makeTemp(opts.tmpRoot);
  try {
    const git = (args: string[], what: string): Promise<string> =>
      exec("git", ["-C", clone, ...args], cwd, label, what, gitEnv);
    await git(["init", "-q"], "preparing a git folder");
    await git(["remote", "add", "origin", url], "preparing a git folder");
    await git(["fetch", "-q", "--depth", "1", "origin", sha], `fetching ${sha} from ${url}`);
    // An uncompressed tar: gzip output differs between git versions and settings, so the
    // checksum would too. Line endings are pinned for the same reason.
    const tgz = path.join(tmp, "kit.tar");
    await git(
      [
        "-c",
        "core.autocrlf=false",
        "-c",
        "core.eol=lf",
        "archive",
        "--format=tar",
        "--prefix=package/",
        "-o",
        tgz,
        sha,
      ],
      `packing ${sha}`,
    );
    return {
      kind: "git",
      tgz,
      npmLayout: true,
      resolved: `git+${url}#${sha}`,
      ref,
      origin: gitOrigin(url, ref),
    };
  } finally {
    removeTemp(clone);
  }
}

function realPath(p: string, label: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    throw new FetchError(`Kit '${label}': ${p} does not exist.`);
  }
}

/**
 * Reads a `.tgz` kit. With a locked checksum, the kept copy is read when there is one, so the
 * file may be gone; the origin stays the path the lockfile recorded (the caller passes a locked
 * entry only when it names `file`), so cache folder and approval stay the same.
 */
function fetchTgz(label: string, file: string, tmp: string, locked?: LockedKit): Fetched {
  const tgz = path.join(tmp, "kit.tgz");
  const kept = locked?.integrity !== undefined ? keptTarball(locked.integrity) : undefined;
  if (kept !== undefined) {
    fs.copyFileSync(kept, tgz);
    fs.chmodSync(tgz, 0o644);
    const recorded = `file:${realPathOf(file)}`;
    return { kind: "tgz", tgz, npmLayout: true, resolved: recorded, origin: recorded };
  }
  const real = realPath(file, label);
  if (!fs.statSync(real).isFile()) throw new FetchError(`Kit '${label}': ${real} is not a file.`);
  fs.copyFileSync(real, tgz);
  return { kind: "tgz", tgz, npmLayout: true, resolved: `file:${real}`, origin: `file:${real}` };
}

function fetchFolder(label: string, folder: string): Fetched {
  const real = realPath(folder, label);
  if (!fs.statSync(real).isDirectory()) {
    throw new FetchError(`Kit '${label}': ${real} is not a folder.`);
  }
  return {
    kind: "folder",
    folder: real,
    npmLayout: false,
    resolved: `file:${real}`,
    origin: `file:${real}`,
  };
}

/**
 * Fetches a kit with npm or git, or reads a `.tgz` or folder. Nothing from the kit runs: npm
 * packs with `--ignore-scripts`, git only fetches and archives. With `opts.locked`, fetches what
 * the lockfile recorded and fails when the checksum differs.
 */
export async function fetchKit(
  name: string | undefined,
  source: KitSource,
  opts: FetchOptions,
): Promise<Fetched> {
  const label = name ?? describeSource(source);
  // A reference to the user-wide list is loaded from there, never fetched.
  if (source.kind === "user") throw new FetchError(`Kit '${label}' comes from your own kits.`);
  if (source.kind === "folder") return fetchFolder(label, source.path);
  if (name?.startsWith("-")) throw new FetchError(`'${name}' is not a valid kit name.`);
  if (source.kind === "git") checkGitSource(label, source.url, source.ref);
  const tmp = makeTemp(opts.tmpRoot);
  try {
    let f: Fetched;
    if (source.kind === "npm") {
      if (name === undefined) throw new FetchError("A kit from npm needs a name.");
      checkNpmName(name);
      f = await fetchNpm(name, source.range, opts, tmp);
    } else if (source.kind === "git") {
      f = await fetchGit(label, source.url, source.ref, opts, tmp);
    } else {
      f = fetchTgz(label, source.path, tmp, opts.locked);
    }
    // A branch that moved on is a new commit: its checksum is recorded, not compared.
    const moved = f.kind === "git" && f.resolved !== opts.locked?.resolved;
    const expected = opts.locked?.integrity;
    if (expected !== undefined && f.tgz !== undefined && !moved) {
      const actual = integrityOf(f.tgz);
      if (actual !== expected) {
        throw new FetchError(
          `Kit '${label}': the checksum of ${f.resolved} is ${actual}, but the lockfile expects ${expected}. The kit changed since it was locked.`,
        );
      }
    }
    return f;
  } catch (err) {
    removeTemp(tmp);
    throw err;
  }
}
