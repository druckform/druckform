import { type SpawnSyncReturns, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { missingToolError } from "../engine/tool-error.js";
import {
  classifyPaths,
  landlockArgs,
  MIN_LINUX,
  SYSTEM_READ_PATHS,
  tectonicCacheDir,
} from "./containment.js";
import { isSameFile, namesFolder, replaceFile } from "./output-file.js";

export interface TectonicResult {
  ok: boolean;
  /** What Tectonic printed. */
  log: string;
  /** TeX's own log after a failure; absent when Tectonic stopped before it ran TeX. */
  texLog?: string;
  /** The log file, written only after a failure. */
  logPath?: string;
  /** Tectonic ran under Landlock (`DRUCKFORM_LATEX_CONTAINMENT=landlock`). */
  contained: boolean;
}

/** The PDF could not be written to the requested place. */
export class OutputError extends Error {}

/** Tectonic was to run contained, and the containment could not be set up. */
export class ContainmentError extends Error {}

/** Ends every ContainmentError message. */
const STOPPED = "The render was stopped; druckform never renders uncontained in Docker.";

/** The first executable file named `name` in a PATH value. */
function findOnPath(name: string, pathValue: string | undefined): string | undefined {
  for (const dir of (pathValue ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Not here, or not executable.
    }
  }
  return undefined;
}

/** Runs `step`, and turns a file system error into one that names the output path. */
function writing<T>(outputPdf: string, step: () => T): T {
  try {
    return step();
  } catch (err) {
    throw new OutputError(
      `Cannot write ${outputPdf}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function readIfPresent(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Writes Tectonic's output and TeX's own log, which the output refers to, next to where the
 * PDF would be. Returns undefined when that is not possible: the render's own error counts.
 */
function writeLog(
  output: string,
  texLog: string | undefined,
  outputPdf: string,
  document: string | undefined,
): string | undefined {
  const logPath = `${outputPdf.replace(/\.pdf$/, "")}.druck.log`;
  if (document !== undefined && isSameFile(logPath, document)) return undefined;
  try {
    const details = texLog === undefined ? "" : `\ndocument.log:\n${texLog}`;
    replaceFile(logPath, (file) => fs.writeFileSync(file, output + details, "utf8"));
    return logPath;
  } catch {
    return undefined;
  }
}

/**
 * `document`: the file being rendered, which the log must not replace. `readable`: the files
 * and folders Tectonic may read besides the system's, when it runs contained
 * (`DRUCKFORM_LATEX_CONTAINMENT=landlock`, set by the Docker image).
 */
export function runTectonic(
  texPath: string,
  outputPdf: string,
  document?: string,
  readable: string[] = [],
  deps: { spawn?: typeof spawnSync; env?: NodeJS.ProcessEnv } = {},
): TectonicResult {
  const spawn = deps.spawn ?? spawnSync;
  const env = deps.env ?? process.env;
  if (namesFolder(outputPdf)) {
    throw new OutputError(`${outputPdf} is a folder. Name a PDF file with --out.`);
  }
  writing(outputPdf, () => fs.mkdirSync(path.dirname(outputPdf), { recursive: true }));

  const workDir = path.dirname(texPath);
  const tectonicArgs = [
    "--keep-logs",
    "--untrusted", // disables shell-escape (tectonic 0.15.0 flag name)
    "--outfmt",
    "pdf",
    "--outdir",
    // The work folder, so nothing named document.* appears in the user's folder.
    workDir,
    texPath,
  ];
  const options = { cwd: workDir, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 } as const;
  const contained = env.DRUCKFORM_LATEX_CONTAINMENT === "landlock";

  let result: SpawnSyncReturns<string>;
  if (contained) {
    const found = findOnPath("tectonic", env.PATH);
    if (found === undefined) throw missingToolError("tectonic");
    const cacheDir = tectonicCacheDir(env, os.homedir());
    try {
      // setpriv opens every rule's path, so it has to exist.
      fs.mkdirSync(cacheDir, { recursive: true });
    } catch (err) {
      throw new ContainmentError(
        `LaTeX could not be contained: cannot create ${cacheDir}: ${err instanceof Error ? err.message : String(err)}. ${STOPPED}`,
      );
    }
    const args = landlockArgs({
      tectonic: fs.realpathSync(found),
      readable: classifyPaths([...SYSTEM_READ_PATHS, ...readable]),
      writable: [workDir, cacheDir],
      tectonicArgs,
    });
    result = spawn("setpriv", args, options);
    if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new ContainmentError(`LaTeX could not be contained: setpriv was not found. ${STOPPED}`);
    }
    const stderr = (result.stderr ?? "").trimStart();
    if (result.status !== 0 && stderr.startsWith("setpriv:")) {
      const reason = (stderr.split("\n")[0] ?? "").replace(/^setpriv:\s*/, "");
      throw new ContainmentError(
        `LaTeX could not be contained: ${reason} (host kernel ${os.release()}; druckform's Docker image needs Linux ${MIN_LINUX} or later with Landlock enabled). ${STOPPED}`,
      );
    }
  } else {
    result = spawn("tectonic", tectonicArgs, options);
    if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
      throw missingToolError("tectonic");
    }
  }

  const log = (result.stdout ?? "") + (result.stderr ?? "");

  // Tectonic names its files after the input (document.tex -> document.pdf, document.log).
  const produced = (ext: string) =>
    path.join(path.dirname(texPath), `${path.basename(texPath, path.extname(texPath))}${ext}`);

  if (result.status !== 0) {
    const texLog = readIfPresent(produced(".log"));
    const logPath = writeLog(log, texLog, outputPdf, document);
    return {
      ok: false,
      log,
      contained,
      ...(texLog !== undefined && { texLog }),
      ...(logPath !== undefined && { logPath }),
    };
  }
  // Copied first: the work folder may be on another file system.
  writing(outputPdf, () =>
    replaceFile(outputPdf, (file) => fs.copyFileSync(produced(".pdf"), file)),
  );
  return { ok: true, log, contained };
}
