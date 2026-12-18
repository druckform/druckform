import type { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveErrorFinding } from "../commands/resolve-document.js";
import { findProjectFile, loadProject, type Project, ProjectError } from "../project/project.js";
import {
  ApprovalError,
  type Asker,
  approvalsFile,
  ensureProjectApproved,
  projectHasCode,
  terminalAsker,
} from "../sandbox/approvals.js";
import type { RenderContract } from "../sdk/types.js";
import { collectMountDirs, defaultImage, relayToDocker, stripEngineFlag } from "./docker-relay.js";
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

/** The project the command runs in; undefined without one or when druckform.yaml is invalid. */
function projectAt(startDir: string): Project | undefined {
  const file = findProjectFile(startDir);
  if (file === undefined) return undefined;
  try {
    return loadProject(file);
  } catch (err) {
    // The CLI in the container reports the invalid file.
    if (err instanceof ProjectError) return undefined;
    throw err;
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
    const project = projectAt(document === undefined ? cwd : path.dirname(document));
    if (project) {
      try {
        await ensureProjectApproved(project, d.asker ?? terminalAsker(), d.home);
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
          stdout(`${JSON.stringify({ ...contract, project: project.file }, null, 2)}\n`);
        } else {
          stderr(`${err.message}\n`);
        }
        exit(1);
        return;
      }
    }
    const envNames = project && projectHasCode(project) ? project.permissions.env : [];
    const templatesDir = env.DRUCKFORM_TEMPLATES_DIR;
    const mountDirs = collectMountDirs({
      cwd,
      ...opts.paths,
      ...(opts.paths.in ? { extraFiles: glossaryFiles(opts.paths.in, cwd) } : {}),
      extraDirs: projectMountDirs(document === undefined ? cwd : path.dirname(document)),
      ...(templatesDir ? { templatesDir } : {}),
    });
    const image = env.DRUCK_DOCKER_IMAGE ?? defaultImage();
    const platform = env.DRUCK_DOCKER_PLATFORM;
    const spec = {
      passthrough: stripEngineFlag(opts.rawArgs),
      cwd,
      mountDirs,
      ...(templatesDir ? { templatesDir } : {}),
      image,
      ...(platform ? { platform } : {}),
      approvalsFile: approvalsFile(d.home),
      envNames,
    };
    const code = relayToDocker(spec, d.spawn);
    exit(code);
    return;
  }
  await opts.local();
}
