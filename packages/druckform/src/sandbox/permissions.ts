/** What a project or kit asks its code components to be allowed to do. */
export interface Permissions {
  network: boolean;
  readProject: boolean;
  writeProject: boolean;
  programs: boolean;
  /** Names of environment variables the code may read. */
  env: string[];
}

export const NO_PERMISSIONS: Permissions = {
  network: false,
  readProject: false,
  writeProject: false,
  programs: false,
  env: [],
};

/** What bundled code has: it runs in the main process without restrictions. */
export const ALL_PERMISSIONS: Permissions = {
  network: true,
  readProject: true,
  writeProject: true,
  programs: true,
  env: [],
};

const FLAGS = ["network", "readProject", "writeProject", "programs"] as const;
const KEYS = [...FLAGS, "env"];
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Reads a `permissions` map; `where` names the file for the error messages. */
export function parsePermissions(raw: unknown, where: string): Permissions {
  if (raw === undefined || raw === null) return { ...NO_PERMISSIONS, env: [] };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${where}: 'permissions' must be a map.`);
  }
  const map = raw as Record<string, unknown>;
  for (const key of Object.keys(map)) {
    if (KEYS.includes(key)) continue;
    const list = KEYS.map((k) => `'${k}'`).join(", ");
    throw new Error(`${where}: unknown key 'permissions.${key}'. Allowed: ${list}.`);
  }
  const result: Permissions = { ...NO_PERMISSIONS, env: [] };
  for (const flag of FLAGS) {
    const value = map[flag];
    if (value === undefined) continue;
    if (typeof value !== "boolean") {
      throw new Error(`${where}: 'permissions.${flag}' must be true or false.`);
    }
    result[flag] = value;
  }
  const env = map.env;
  if (env !== undefined) {
    if (!Array.isArray(env) || !env.every((n) => typeof n === "string" && ENV_NAME_RE.test(n))) {
      throw new Error(`${where}: 'permissions.env' must be a list of environment variable names.`);
    }
    result.env = [...(env as string[])];
  }
  return result;
}

export function grantsAnything(p: Permissions): boolean {
  return FLAGS.some((f) => p[f]) || p.env.length > 0;
}

/** Whether everything in `requested` is also in `approved`. */
export function covers(approved: Permissions, requested: Permissions): boolean {
  return (
    FLAGS.every((f) => !requested[f] || approved[f]) &&
    requested.env.every((n) => approved.env.includes(n))
  );
}

/** One line per granted permission, for the approval prompt. */
export function describePermissions(p: Permissions): string[] {
  const lines: string[] = [];
  if (p.network) lines.push("use the network");
  if (p.readProject) lines.push("read the files of the project folder");
  if (p.writeProject) lines.push("write to the project folder");
  if (p.programs) {
    lines.push("run programs: it can do anything you can, the other permissions limit nothing");
  }
  if (p.env.length > 0) lines.push(`read the environment variables ${p.env.join(", ")}`);
  return lines;
}

/** The Node flags for the restricted process. Paths are taken as given. */
export function childNodeArgs(
  p: Permissions,
  o: { readDirs: string[]; projectDir: string; nodeMajor: number },
): string[] {
  // --no-warnings hides Node's warnings about the permission flags on every start; the child
  // prints the component's own warnings itself.
  const args = ["--permission", "--max-old-space-size=512", "--no-warnings"];
  for (const dir of o.readDirs) args.push(`--allow-fs-read=${dir}`);
  if (p.readProject) args.push(`--allow-fs-read=${o.projectDir}`);
  if (p.writeProject) args.push(`--allow-fs-write=${o.projectDir}`);
  if (p.programs) args.push("--allow-child-process");
  // The flag exists from Node 26.
  if (p.network && o.nodeMajor >= 26) args.push("--allow-net");
  return args;
}

/** The environment of the restricted process: the named variables, plus PATH for programs. */
export function childEnv(p: Permissions, env: NodeJS.ProcessEnv): Record<string, string> {
  const names = p.programs ? [...p.env, "PATH"] : p.env;
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = env[name];
    if (value !== undefined) out[name] = value;
  }
  return out;
}
