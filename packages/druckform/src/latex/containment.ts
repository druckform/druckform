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

/**
 * The filesystem rights the ruleset handles, listed rather than `fs`: setpriv's `fs` also
 * handles `refer` (Linux 5.19) and `truncate` (Linux 6.2), and the kernel rejects a ruleset
 * with rights it does not know. These are Landlock ABI 1, so containment works on Linux 5.13
 * or later. Without `refer`, renames and links across folders are denied, which Tectonic does
 * not need; without `truncate`, truncating still needs `write-file` to open the file.
 */
export const HANDLED_RIGHTS =
  "execute,write-file,read-file,read-dir,remove-dir,remove-file,make-char,make-dir,make-reg,make-sock,make-fifo,make-block,make-sym";

/** The oldest Linux whose Landlock knows every right in HANDLED_RIGHTS. */
export const MIN_LINUX = "5.13";

const WRITE_RIGHTS = "read-file,read-dir,write-file,make-reg,make-dir,remove-file,remove-dir";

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
    `fs:${HANDLED_RIGHTS}`,
    // Only the Tectonic binary may run. That is enough because the image's Tectonic is a
    // static build; a dynamically linked one would also need execute on its loader.
    ...rule("execute,read-file", spec.tectonic),
    ...spec.readable.flatMap((r) =>
      rule(r.kind === "dir" ? "read-file,read-dir" : "read-file", r.path),
    ),
    ...spec.writable.flatMap((w) => rule(WRITE_RIGHTS, w)),
    spec.tectonic,
    ...spec.tectonicArgs,
  ];
}
