import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { missingToolError } from "../engine/tool-error.js";
import type { StyleConfig } from "../sdk/types.js";
import { invalidThemeFile, readThemeFile } from "./theme-file.js";

const PLANTUML_JAR = process.env.PLANTUML_JAR ?? "/usr/local/lib/plantuml.jar";
const SKIN_KEY = "diagrams.plantuml.skinRef";

export function renderPlantUML(
  content: string,
  styleConfig: StyleConfig,
  workDir: string,
  index: number,
  styleDir?: string,
): string {
  const inputFile = path.join(workDir, `plantuml-${index}.puml`);
  const svgFile = path.join(workDir, `plantuml-${index}.svg`);
  const pdfFile = path.join(workDir, `plantuml-${index}.pdf`);

  // Prepend skin if configured — skin files live beside style.yaml, not in workDir
  const skinRef = styleConfig.diagrams?.plantuml?.skinRef;
  const skin = skinRef ? readThemeFile(styleDir ?? workDir, skinRef, SKIN_KEY).file : undefined;
  const run = (text: string) => {
    fs.writeFileSync(inputFile, text, "utf8");
    return spawnSync("java", ["-jar", PLANTUML_JAR, "-tsvg", "-o", workDir, inputFile], {
      encoding: "utf8",
    });
  };
  const result = run(skin ? `!include ${skin}\n${content}` : content);
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    throw missingToolError("java (for PlantUML)");
  }
  if (result.status !== 0) {
    // PlantUML does not say which file is at fault; without the skin only the diagram can be.
    if (skin && run(content).status === 0) throw invalidThemeFile(skin, SKIN_KEY, result.stderr);
    throw new Error(`PlantUML rendering failed: ${result.stderr}`);
  }

  // Convert SVG → PDF
  const pdfResult = spawnSync("rsvg-convert", ["-f", "pdf", "-o", pdfFile, svgFile], {
    encoding: "utf8",
  });
  if (pdfResult.error && (pdfResult.error as NodeJS.ErrnoException).code === "ENOENT") {
    throw missingToolError("rsvg-convert");
  }
  if (pdfResult.status !== 0) {
    throw new Error(`SVG→PDF conversion failed: ${pdfResult.stderr}`);
  }

  return pdfFile;
}
