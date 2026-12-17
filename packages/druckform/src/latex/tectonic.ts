import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { missingToolError } from "../engine/tool-error.js";
import { isSameFile, namesFolder, replaceFile } from "./output-file.js";

export interface TectonicResult {
  ok: boolean;
  /** What Tectonic printed. */
  log: string;
  /** The log file, written only after a failure. */
  logPath?: string;
}

/** The PDF could not be written to the requested place. */
export class OutputError extends Error {}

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

/**
 * Writes Tectonic's output and TeX's own log, which the output refers to, next to where the
 * PDF would be. Returns undefined when that is not possible: the render's own error counts.
 */
function writeLog(
  output: string,
  texLog: string,
  outputPdf: string,
  document: string | undefined,
): string | undefined {
  const logPath = `${outputPdf.replace(/\.pdf$/, "")}.druck.log`;
  if (document !== undefined && isSameFile(logPath, document)) return undefined;
  try {
    // Missing when Tectonic stopped before it ran TeX.
    const details = fs.existsSync(texLog)
      ? `\n${path.basename(texLog)}:\n${fs.readFileSync(texLog, "utf8")}`
      : "";
    replaceFile(logPath, (file) => fs.writeFileSync(file, output + details, "utf8"));
    return logPath;
  } catch {
    return undefined;
  }
}

/** `document`: the file being rendered, which the log must not replace. */
export function runTectonic(texPath: string, outputPdf: string, document?: string): TectonicResult {
  if (namesFolder(outputPdf)) {
    throw new OutputError(`${outputPdf} is a folder. Name a PDF file with --out.`);
  }
  writing(outputPdf, () => fs.mkdirSync(path.dirname(outputPdf), { recursive: true }));

  const result = spawnSync(
    "tectonic",
    [
      "--keep-logs",
      "--untrusted", // disables shell-escape (tectonic 0.15.0 flag name)
      "--outfmt",
      "pdf",
      "--outdir",
      // The work folder, so nothing named document.* appears in the user's folder.
      path.dirname(texPath),
      texPath,
    ],
    { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
  );

  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    throw missingToolError("tectonic");
  }

  const log = (result.stdout ?? "") + (result.stderr ?? "");

  // Tectonic names its files after the input (document.tex -> document.pdf, document.log).
  const produced = (ext: string) =>
    path.join(path.dirname(texPath), `${path.basename(texPath, path.extname(texPath))}${ext}`);

  if (result.status !== 0) {
    const logPath = writeLog(log, produced(".log"), outputPdf, document);
    return { ok: false, log, ...(logPath !== undefined && { logPath }) };
  }
  // Copied first: the work folder may be on another file system.
  writing(outputPdf, () =>
    replaceFile(outputPdf, (file) => fs.copyFileSync(produced(".pdf"), file)),
  );
  return { ok: true, log };
}
