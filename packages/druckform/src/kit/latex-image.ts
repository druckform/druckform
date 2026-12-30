import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defaultImage } from "../engine/docker-relay.js";
import { PREWARMED_PACKAGES } from "../latex/prewarmed.js";
import type { KitEntry } from "./loader.js";

export interface ProcResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

/** Runs a program and waits for it; injectable so tests never touch Docker or Tectonic. */
export type ProcRunner = (cmd: string, args: string[], opts?: { cwd?: string }) => ProcResult;

export const realRunner: ProcRunner = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const result: ProcResult = { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  if (r.error) result.error = r.error;
  return result;
};

export const succeeded = (r: ProcResult): boolean => r.error === undefined && r.status === 0;
const isNotFound = (r: ProcResult): boolean =>
  (r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";

/** The LaTeX packages the kits list, sorted and unique, without those the image already warms. */
export function packageSet(kits: KitEntry[]): string[] {
  const set = new Set<string>();
  for (const kit of kits) for (const p of kit.latex) set.add(p);
  for (const p of PREWARMED_PACKAGES) set.delete(p);
  return [...set].sort();
}

/** The image the Docker relay runs. */
export function baseImage(env: NodeJS.ProcessEnv): string {
  return env.DRUCK_DOCKER_IMAGE ?? defaultImage();
}

/** `druckform-latex:<16 hex>`, from the base image's ID and the sorted package set. */
export function latexImageName(baseId: string, packages: string[]): string {
  const hex = crypto
    .createHash("sha256")
    .update([baseId, ...[...packages].sort()].join("\n"))
    .digest("hex")
    .slice(0, 16);
  return `druckform-latex:${hex}`;
}

/**
 * A one-line document that loads each package, so Tectonic downloads what they need. The body
 * must not be empty: Tectonic produces no output for an empty page and then fails.
 *
 * The image name hashes only the base image ID and the packages, so a change to this text does
 * not rebuild images that already exist.
 */
export function warmTex(packages: string[]): string {
  const uses = packages.map((p) => `\\usepackage{${p}}\n`).join("");
  return `\\documentclass{article}\n${uses}\\begin{document}\n.\n\\end{document}\n`;
}

export type PrepareOutcome =
  | { kind: "none" }
  | { kind: "exists"; image: string }
  | { kind: "built"; image: string; failed: string[] }
  | { kind: "no-docker" }
  | { kind: "no-base"; base: string }
  /** No package loaded; nothing was built. */
  | { kind: "failed"; failed: string[] }
  /** The packages that loaded failed to build together; `failed` holds those that failed alone. */
  | { kind: "build-failed"; failed: string[] };

interface LatexOpts {
  env: NodeJS.ProcessEnv;
  run?: ProcRunner;
}

function withTempDir<T>(files: Record<string, string>, fn: (dir: string) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-latex-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), text, "utf8");
    }
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The base image's ID, or undefined when it is not on the machine (or Docker is missing). */
export function baseImageId(run: ProcRunner, base: string): string | undefined {
  const r = run("docker", ["image", "inspect", "--format", "{{.Id}}", base]);
  const id = r.stdout.trim();
  return succeeded(r) && id !== "" ? id : undefined;
}

function imageExists(run: ProcRunner, image: string): boolean {
  return succeeded(run("docker", ["image", "inspect", image]));
}

function dockerBuild(
  run: ProcRunner,
  env: NodeJS.ProcessEnv,
  base: string,
  packages: string[],
  tag: string,
  labels: string[],
): boolean {
  const dockerfile = `FROM ${base}\nCOPY warm.tex /tmp/warm.tex\nRUN cd /tmp && tectonic --untrusted warm.tex && rm -f warm.tex warm.pdf\n`;
  return withTempDir({ Dockerfile: dockerfile, "warm.tex": warmTex(packages) }, (dir) => {
    const platform = env.DRUCK_DOCKER_PLATFORM ? ["--platform", env.DRUCK_DOCKER_PLATFORM] : [];
    const labelArgs = labels.flatMap((l) => ["--label", l]);
    return succeeded(run("docker", ["build", ...platform, "-t", tag, ...labelArgs, dir]));
  });
}

/**
 * Builds the derived image with the kits' LaTeX packages unless it exists. When the packages
 * fail to load together, warms each alone and builds the image from the ones that load.
 */
export function prepareLatexImage(kits: KitEntry[], opts: LatexOpts): PrepareOutcome {
  const run = opts.run ?? realRunner;
  const packages = packageSet(kits);
  if (packages.length === 0) return { kind: "none" };
  if (!succeeded(run("docker", ["info"]))) return { kind: "no-docker" };

  const base = baseImage(opts.env);
  const baseId = baseImageId(run, base);
  if (baseId === undefined) return { kind: "no-base", base };

  const image = latexImageName(baseId, packages);
  if (imageExists(run, image)) return { kind: "exists", image };

  const build = (pkgs: string[]) =>
    dockerBuild(run, opts.env, base, pkgs, image, [
      `org.druckform.base=${base}`,
      `org.druckform.packages=${pkgs.join(",")}`,
    ]);
  if (build(packages)) return { kind: "built", image, failed: [] };

  const loaded: string[] = [];
  const failed: string[] = [];
  const probes: string[] = [];
  for (const p of packages) {
    const tag = `druckform-latex-probe:${crypto.randomBytes(8).toString("hex")}`;
    if (dockerBuild(run, opts.env, base, [p], tag, [])) {
      loaded.push(p);
      probes.push(tag);
    } else {
      failed.push(p);
    }
  }
  if (probes.length > 0) run("docker", ["image", "rm", ...probes]);

  if (loaded.length === 0) return { kind: "failed", failed: packages };
  if (!build(loaded)) return { kind: "build-failed", failed };
  return { kind: "built", image, failed };
}

/** The kits' package set and, when it is on the machine, the derived image for it. */
export function findLatexImage(
  kits: KitEntry[],
  opts: LatexOpts,
): { packages: string[]; image?: string } {
  const run = opts.run ?? realRunner;
  const packages = packageSet(kits);
  if (packages.length === 0) return { packages };
  const baseId = baseImageId(run, baseImage(opts.env));
  if (baseId === undefined) return { packages };
  const image = latexImageName(baseId, packages);
  return imageExists(run, image) ? { packages, image } : { packages };
}

/**
 * Compiles the kits' packages with a local Tectonic so its normal cache holds them. Returns
 * warning lines; none when Tectonic is not installed.
 */
export function warmLocalTectonic(kits: KitEntry[], opts: LatexOpts): string[] {
  const run = opts.run ?? realRunner;
  const packages = packageSet(kits);
  if (packages.length === 0) return [];
  const r = withTempDir({ "warm.tex": warmTex(packages) }, (dir) =>
    run("tectonic", ["--untrusted", "warm.tex"], { cwd: dir }),
  );
  if (isNotFound(r) || succeeded(r)) return [];
  const reason = r.stderr.split("\n").find((l) => l.trim() !== "") ?? r.error?.message ?? "";
  return [`Could not warm the local LaTeX cache: ${reason.trim()}`];
}
