import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Read this package's own version. Dual-path: src/engine (tests) and bundled dist/ (cli). */
export function resolveVersion(): string {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(dir, "../../package.json"), // src/engine → <pkg>/package.json
    path.resolve(dir, "../package.json"), // dist/ (bundled cli.js) → <pkg>/package.json
  ];
  for (const c of candidates) {
    try {
      const pkg = JSON.parse(fs.readFileSync(c, "utf8")) as { name?: string; version?: string };
      if (pkg.name === "@druckform/core" && pkg.version) return pkg.version;
    } catch {
      // try next candidate
    }
  }
  return "latest";
}

export function defaultImage(): string {
  return `ghcr.io/druckform/druckform:${resolveVersion()}`;
}

export function stripEngineFlag(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (a === "--engine") {
      i++; // also skip its value
      continue;
    }
    if (a.startsWith("--engine=")) continue;
    out.push(a);
  }
  return out;
}

export interface MountSpec {
  cwd: string;
  in?: string | undefined;
  out?: string | undefined;
  assets?: string | undefined;
  style?: string | undefined;
  templatesDir?: string | undefined;
  /** Extra files whose parent directories must be visible in the container. */
  extraFiles?: string[] | undefined;
  /** Extra directories that must be visible in the container. */
  extraDirs?: string[] | undefined;
}

/** Absolute, deduped directories to bind-mount identically into the container. */
export function collectMountDirs(m: MountSpec): string[] {
  const dirs = new Set<string>([path.resolve(m.cwd)]);
  const fileParent = (p?: string) => {
    if (p) dirs.add(path.dirname(path.resolve(m.cwd, p)));
  };
  const dir = (p?: string) => {
    if (p) dirs.add(path.resolve(m.cwd, p));
  };
  fileParent(m.in);
  fileParent(m.out);
  fileParent(m.style);
  for (const f of m.extraFiles ?? []) fileParent(f);
  dir(m.assets);
  dir(m.templatesDir);
  for (const d of m.extraDirs ?? []) dir(d);
  return [...dirs];
}

export interface DockerArgsSpec {
  passthrough: string[];
  cwd: string;
  mountDirs: string[];
  templatesDir?: string;
  image: string;
  /** Force a target platform (e.g. "linux/amd64"), from DRUCK_DOCKER_PLATFORM. */
  platform?: string;
  /** The host's druckform home; the CLI in the image uses the same path. */
  druckformHome?: string;
  /** The host's approvals file; mounted read-only at the same path when it exists. */
  approvalsFile?: string;
  /** Folders mounted read-only at the same path, such as installed kits. */
  readOnlyDirs?: string[];
  /** Files mounted read-only at the same path when they exist, such as the user-wide kit list. */
  readOnlyFiles?: string[];
  /** Approved environment variable names; Docker copies their values from the host. */
  envNames?: string[];
}

export function buildDockerArgs(s: DockerArgsSpec): string[] {
  const args = ["run"];
  if (s.platform) args.push("--platform", s.platform);
  args.push("--rm", "-w", s.cwd);
  // Pin the container to the local engine. Without this the CLI inside the image
  // re-runs engine resolution in `auto` mode; if any probed tool is missing there
  // it decides to relay again, finds no `docker` binary, and exits 127 — masking
  // the real "tool X is missing from the image" error.
  args.push("-e", "DRUCK_ENGINE=local");
  for (const d of s.mountDirs) args.push("-v", `${d}:${d}`);
  if (s.templatesDir) {
    args.push("-e", `DRUCKFORM_TEMPLATES_DIR=${path.resolve(s.cwd, s.templatesDir)}`);
  }
  // The image runs as root; it finds the host's approvals, kit lists and kit cache through
  // DRUCKFORM_HOME, at the paths they have on the host.
  if (s.druckformHome) args.push("-e", `DRUCKFORM_HOME=${s.druckformHome}`);
  for (const d of s.readOnlyDirs ?? []) args.push("-v", `${d}:${d}:ro`);
  const files = [
    ...(s.approvalsFile !== undefined ? [s.approvalsFile] : []),
    ...(s.readOnlyFiles ?? []),
  ];
  for (const f of files) {
    if (fs.existsSync(f)) args.push("-v", `${f}:${f}:ro`);
  }
  // A bare name: Docker takes the value from the host, and leaves an unset variable unset.
  for (const name of s.envNames ?? []) args.push("-e", name);
  args.push(s.image, ...s.passthrough);
  return args;
}

export function relayToDocker(s: DockerArgsSpec, spawn: typeof spawnSync = spawnSync): number {
  const res = spawn("docker", buildDockerArgs(s), { stdio: "inherit" });
  if (res.error && (res.error as NodeJS.ErrnoException).code === "ENOENT") {
    process.stderr.write(
      "druck: 'docker' not found — install Docker, or set DRUCK_ENGINE=local and install the render tools.\n",
    );
    return 127;
  }
  return res.status ?? 1;
}
