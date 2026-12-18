import fs from "node:fs";
import path from "node:path";

export type AllowedPath = { path: string; kind: "file" | "dir" };

export const SYSTEM_READ_PATHS: readonly string[] = [
  "/usr",
  "/etc/fonts",
  "/var/cache/fontconfig",
  "/etc/ssl",
  "/etc/ca-certificates",
  "/etc/resolv.conf",
  "/etc/hosts",
  "/etc/nsswitch.conf",
  "/etc/host.conf",
];

const WRITE_RIGHTS =
  "read-file,read-dir,write-file,make-reg,make-dir,remove-file,remove-dir,refer,truncate";

/** Resolves paths to absolute, drops missing ones, dedupes, and tells files from folders. */
export function classifyPaths(paths: Iterable<string>): AllowedPath[] {
  const seen = new Set<string>();
  const out: AllowedPath[] = [];
  for (const p of paths) {
    const abs = path.resolve(p);
    if (seen.has(abs)) continue;
    seen.add(abs);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(abs);
    } catch {
      continue;
    }
    out.push({ path: abs, kind: stat.isDirectory() ? "dir" : "file" });
  }
  return out;
}

export function tectonicCacheDir(env: NodeJS.ProcessEnv, home: string): string {
  if (env.TECTONIC_CACHE_DIR) return env.TECTONIC_CACHE_DIR;
  return path.join(env.XDG_CACHE_HOME || path.join(home, ".cache"), "Tectonic");
}

/** The arguments for `setpriv` that run Tectonic under a Landlock filesystem ruleset. */
export function landlockArgs(spec: {
  tectonic: string;
  readable: AllowedPath[];
  writable: string[];
  tectonicArgs: string[];
}): string[] {
  const rule = (rights: string, target: string) => [
    "--landlock-rule",
    `path-beneath:${rights}:${target}`,
  ];
  return [
    "--no-new-privs",
    "--landlock-access",
    "fs",
    ...rule("execute,read-file", spec.tectonic),
    ...spec.readable.flatMap((r) =>
      rule(r.kind === "dir" ? "read-file,read-dir" : "read-file", r.path),
    ),
    ...spec.writable.flatMap((w) => rule(WRITE_RIGHTS, w)),
    spec.tectonic,
    ...spec.tectonicArgs,
  ];
}
