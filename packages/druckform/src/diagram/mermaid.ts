import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { missingToolError } from "../engine/tool-error.js";
import type { StyleConfig } from "../sdk/types.js";
import { DiagramError } from "./diagram-error.js";
import { readThemeFile } from "./theme-file.js";

const THEME_KEY = "diagrams.mermaid.themeVariablesRef";

function loadThemeVariables(dir: string, ref: string): Record<string, string> {
  const { file, text } = readThemeFile(dir, ref, THEME_KEY);
  const invalid = (reason: string) =>
    new DiagramError("style", `${THEME_KEY}: the theme file '${file}' is not valid: ${reason}`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw invalid((err as Error).message);
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw invalid("it must be a JSON object.");
  }
  return data as Record<string, string>;
}

export function renderMermaid(
  content: string,
  styleConfig: StyleConfig,
  workDir: string,
  index: number,
  styleDir?: string,
): string {
  const inputFile = path.join(workDir, `mermaid-${index}.mmd`);
  const svgFile = path.join(workDir, `mermaid-${index}.svg`);
  const pdfFile = path.join(workDir, `mermaid-${index}.pdf`);
  const configFile = path.join(workDir, `mermaid-${index}.config.json`);
  const puppeteerFile = path.join(workDir, `mermaid-${index}.puppeteer.json`);

  fs.writeFileSync(inputFile, content, "utf8");

  const mermaidCfg = styleConfig.diagrams?.mermaid;
  const theme = mermaidCfg?.theme ?? "default";

  // Brand colours: inline themeVariables win; otherwise load themeVariablesRef.
  let themeVariables = mermaidCfg?.themeVariables;
  if (!themeVariables && mermaidCfg?.themeVariablesRef) {
    themeVariables = loadThemeVariables(styleDir ?? workDir, mermaidCfg.themeVariablesRef);
  }

  // htmlLabels:false forces SVG <text> labels (librsvg cannot render the HTML in
  // <foreignObject> that Mermaid emits by default, so it would drop every label).
  const config: Record<string, unknown> = { htmlLabels: false, flowchart: { htmlLabels: false } };
  const args = ["-i", inputFile, "-o", svgFile];
  const hasVars = !!themeVariables && Object.keys(themeVariables).length > 0;
  if (hasVars) {
    // themeVariables are only honoured under the "base" theme, and `-t base` is
    // rejected by the mmdc CLI — so set the theme in the config and drop -t.
    config.theme = "base";
    config.themeVariables = themeVariables;
  } else {
    args.push("-t", theme);
  }
  fs.writeFileSync(configFile, JSON.stringify(config), "utf8");
  args.push("-c", configFile);

  // Puppeteer launch flags. Chromium's setuid sandbox cannot initialise as root,
  // which is how the render runs inside the Docker image, so mmdc would fail with
  // "Running as root without --no-sandbox is not supported". Harmless elsewhere.
  // --disable-dev-shm-usage avoids crashes on the small default /dev/shm.
  fs.writeFileSync(
    puppeteerFile,
    JSON.stringify({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }),
    "utf8",
  );
  args.push("-p", puppeteerFile);

  const result = spawnSync("mmdc", args, { encoding: "utf8" });
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    throw missingToolError("mmdc");
  }
  if (result.status !== 0) {
    throw new Error(`mermaid rendering failed: ${result.stderr}`);
  }

  // With htmlLabels:false, Mermaid emits each word as its own <tspan> with a
  // leading space; librsvg applies default SVG whitespace handling and strips that
  // leading space, so adjacent words collide ("Neuer Artikel" → "NeuerArtikel").
  // Force xml:space="preserve" on the SVG <text> elements to keep the spaces.
  const svg = fs.readFileSync(svgFile, "utf8").replaceAll("<text ", '<text xml:space="preserve" ');
  fs.writeFileSync(svgFile, svg, "utf8");

  // Convert SVG → PDF using rsvg-convert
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
