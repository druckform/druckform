import type { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveErrorFinding } from "../commands/resolve-document.js";
import { druckformHome } from "../home.js";
import { installedKits } from "../kit/install/installed.js";
import { baseImage, findLatexImage, type ProcRunner, realRunner } from "../kit/latex-image.js";
import type { KitEntry } from "../kit/loader.js";
import { findProjectFile, loadProject, type Project, ProjectError } from "../project/project.js";
import {
  ApprovalError,
  type Asker,
  approvalsFile,
  ensureKitsApproved,
  ensureProjectApproved,
  projectHasCode,
  terminalAsker,
} from "../sandbox/approvals.js";
import type { RenderContract } from "../sdk/types.js";
import { collectMountDirs, relayToDocker, stripEngineFlag } from "./docker-relay.js";
import { glossaryFiles } from "./glossary-mounts.js";
import { formatReport, probeTools, type ToolStatus } from "./probe-tools.js";
import { projectMountDirs } from "./project-mounts.js";
import { decideEngine, resolveEngineMode } from "./resolve-engine.js";

export interface RunEngineOpts {
  engineFlag?: string | undefined;
  rawArgs: string[];
  paths: {
    in?: string | undefined;
    out?: string | undefined;
    assets?: string | undefined;
    style?: string | undefined;
  };
  local: () => Promise<void>;
  deps?: {
    probe?: () => ToolStatus[];
    spawn?: typeof spawnSync;
    /** Runs the `docker image inspect` calls that find the prepared LaTeX image. */
    run?: ProcRunner;
    exit?: (code: number) => void;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    stderr?: (s: string) => void;
    stdout?: (s: string) => void;
    /** The user's home folder, for the approvals file. */
    home?: string;
    asker?: Asker;
  };
}

/**
 * The project the command runs in: undefined without one, null when druckform.yaml is invalid
 * (the CLI in the container reports it).
 */
function projectAt(startDir: string): Project | undefined | null {
  const file = findProjectFile(startDir);
  if (file === undefined) return undefined;
  try {
    return loadProject(file);
  } catch (err) {
    if (err instanceof ProjectError) return null;
    throw err;
  }
}

/**
 * The installed kits the command can load: the project's, or the user-wide list outside a
 * project. A kit that cannot be loaded (not installed, a broken kit) is left to the CLI in the
 * container to report, as a local render would.
 */
function kitsFor(project: Project | undefined | null): KitEntry[] {
  if (project === null) return [];
  try {
    return installedKits(project).kits.filter((k) => k.install !== undefined);
  } catch {
    return [];
  }
}

export async function runWithEngine(opts: RunEngineOpts): Promise<void> {
  const d = opts.deps ?? {};
  const env = d.env ?? process.env;
  const cwd = d.cwd ?? process.cwd();
  const exit = d.exit ?? ((code: number) => process.exit(code));
  const stderr = d.stderr ?? ((s: string) => void process.stderr.write(s));
  const stdout = d.stdout ?? ((s: string) => void process.stdout.write(s));

  const document = opts.paths.in === undefined ? undefined : path.resolve(cwd, opts.paths.in);
  // The command reports a missing document. Docker would first create its folder to mount it.
  if (document !== undefined && !fs.existsSync(document)) {
    await opts.local();
    return;
  }

  const mode = resolveEngineMode(opts.engineFlag, env.DRUCK_ENGINE);
  const { engine, statuses } = decideEngine(mode, d.probe ?? probeTools);
  if (mode === "auto" && statuses) stderr(`${formatReport(statuses, engine)}\n`);

  if (engine === "docker") {
    // Only render and preview-component relay. The approval is checked here, where a terminal
    // can ask; the container has none and reads the stored approval.
    const found = projectAt(document === undefined ? cwd : path.dirname(document));
    const project = found ?? undefined;
    const kits = kitsFor(found);
    const asker = d.asker ?? terminalAsker();
    try {
      if (project) await ensureProjectApproved(project, asker, d.home);
      await ensureKitsApproved(kits, asker, d.home);
    } catch (err) {
      if (!(err instanceof ApprovalError)) throw err;
      if (opts.rawArgs.includes("--json")) {
        // The same error contract the command prints.
        const contract: RenderContract = {
          schemaVersion: "1",
          status: "error",
          pdf: null,
          error: { summary: err.message, findings: [resolveErrorFinding(err)] },
        };
        const where = project ? { project: project.file } : {};
        stdout(`${JSON.stringify({ ...contract, ...where }, null, 2)}\n`);
      } else {
        stderr(`${err.message}\n`);
      }
      exit(1);
      return;
    }
    const projectEnv = project && projectHasCode(project) ? project.permissions.env : [];
    // Every kit with code is approved by now; a kit without code runs nothing that reads env.
    const kitEnv = kits.filter((k) => k.install?.hasCode).flatMap((k) => k.permissions.env);
    const envNames = [...new Set([...projectEnv, ...kitEnv])];
    const home = d.home !== undefined ? path.join(d.home, ".druckform") : druckformHome();
    const templatesDir = env.DRUCKFORM_TEMPLATES_DIR;
    const mountDirs = collectMountDirs({
      cwd,
      ...opts.paths,
      ...(opts.paths.in ? { extraFiles: glossaryFiles(opts.paths.in, cwd) } : {}),
      extraDirs: projectMountDirs(document === undefined ? cwd : path.dirname(document)),
      ...(templatesDir ? { templatesDir } : {}),
    });
    // The image with the kits' LaTeX packages when it is prepared; never built here.
    const latex = findLatexImage(kits, { env, run: d.run ?? realRunner });
    if (latex.packages.length > 0 && latex.image === undefined) {
      stderr(
        "The LaTeX packages of your kits are not prepared for Docker; this render downloads them. Run druck kit install to prepare them.\n",
      );
    }
    const image = latex.image ?? baseImage(env);
    const platform = env.DRUCK_DOCKER_PLATFORM;
    const spec = {
      passthrough: stripEngineFlag(opts.rawArgs),
      cwd,
      mountDirs,
      ...(templatesDir ? { templatesDir } : {}),
      image,
      ...(platform ? { platform } : {}),
      druckformHome: home,
      approvalsFile: approvalsFile(d.home),
      // Cache folders and folder kits; the user-wide list and its lockfile when they exist.
      readOnlyDirs: [...new Set(kits.map((k) => k.dir))],
      readOnlyFiles: [path.join(home, "kits.yaml"), path.join(home, "kits.lock")],
      envNames,
    };
    const code = relayToDocker(spec, d.spawn);
    exit(code);
    return;
  }
  await opts.local();
}
