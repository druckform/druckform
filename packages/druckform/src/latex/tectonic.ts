import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { missingToolError } from "../engine/tool-error.js";

export interface TectonicResult {
  ok: boolean;
  log: string;
}

/** The PDF or its log could not be written to the requested place. */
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

export function runTectonic(texPath: string, outputPdf: string): TectonicResult {
  // Never the PDF itself, also when --out has no .pdf extension.
  const stem = outputPdf.replace(/\.pdf$/, "");
  const logPath = `${stem}.log`;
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

  // Write full log to disk for human debugging
  writing(outputPdf, () => fs.writeFileSync(logPath, log, "utf8"));

  const ok = result.status === 0;

  // Tectonic names its output after the input stem (document.tex -> document.pdf). Copied, not
  // renamed: the work folder may be on another file system.
  if (ok) {
    const produced = path.join(
      path.dirname(texPath),
      `${path.basename(texPath, path.extname(texPath))}.pdf`,
    );
    writing(outputPdf, () => fs.copyFileSync(produced, outputPdf));
  }

  return {
    ok,
    log,
  };
}
