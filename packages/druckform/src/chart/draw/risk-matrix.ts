import { escapeTeX } from "../../sdk/tex.js";
import type { ChartData, RenderCtx } from "../../sdk/types.js";
import type { ChartParams } from "../render.js";
import { attrNumber } from "../validate.js";
import { chartWords } from "../words.js";
import { cellValue } from "./common.js";
import { tokenColor } from "./palette.js";

const round = (n: number): string => String(Math.round(n * 10000) / 10000);

/**
 * Risk matrix: a levels × levels grid coloured by likelihood × impact, items placed in
 * their cells (IDs when there is an ID column, else names), and a key of IDs below.
 * Impact runs horizontally and likelihood vertically unless `x-axis=likelihood`.
 */
export function drawRiskMatrix(params: ChartParams, data: ChartData, ctx: RenderCtx): string {
  const { x, id, likelihood = 0, impact = 0 } = data.cols;
  const levels = params.levels ? (attrNumber(params.levels) ?? 5) : 5;
  const words = chartWords(data.lang);
  const xIsImpact = params["x-axis"] !== "likelihood";
  const height = params.height ? (attrNumber(params.height) ?? 0.35) : 0.35;
  const cell = height / levels;
  const low = tokenColor(ctx, "riskLow") ?? "druckRiskLowFallback";
  const mid = tokenColor(ctx, "riskMid") ?? "druckRiskMidFallback";
  const high = tokenColor(ctx, "riskHigh") ?? "druckRiskHighFallback";
  // Score 1 is low, the top score high, the middle score mid: two linear mixes, so the
  // middle cells do not turn into a muddy blend of green and red.
  const cellColor = (score: number): string => {
    const t = (score - 1) / (levels * levels - 1);
    return t <= 0.5
      ? `${mid}!${Math.round(t * 200)}!${low}`
      : `${high}!${Math.round((t - 0.5) * 200)}!${mid}`;
  };

  const labels = (key: string): string[] => {
    const v = params[key];
    return v
      ? v.split(",").map((s) => escapeTeX(s.trim()))
      : Array.from({ length: levels }, (_, i) => String(i + 1));
  };
  const impactTitle = escapeTeX(params["impact-title"] ?? words.impactTitle);
  const likelihoodTitle = escapeTeX(params["likelihood-title"] ?? words.likelihoodTitle);
  const xTitle = xIsImpact ? impactTitle : likelihoodTitle;
  const yTitle = xIsImpact ? likelihoodTitle : impactTitle;
  const xLabels = labels(xIsImpact ? "impact-labels" : "likelihood-labels");
  const yLabels = labels(xIsImpact ? "likelihood-labels" : "impact-labels");

  const lines = [`\\begin{tikzpicture}[x=${round(cell)}\\textheight,y=${round(cell)}\\textheight]`];
  for (let i = 1; i <= levels; i++) {
    for (let j = 1; j <= levels; j++) {
      lines.push(`\\fill[${cellColor(i * j)}] (${i - 1},${j - 1}) rectangle (${i},${j});`);
    }
  }
  // Cell borders one by one: TikZ's grid steps in cm, not in cells.
  for (let k = 1; k < levels; k++) {
    lines.push(
      `\\draw[white,line width=1pt] (${k},0) -- (${k},${levels});`,
      `\\draw[white,line width=1pt] (0,${k}) -- (${levels},${k});`,
    );
  }

  const cells = new Map<string, string[]>();
  data.rows.forEach((_, r) => {
    const l = cellValue(data, r, likelihood) ?? 1;
    const im = cellValue(data, r, impact) ?? 1;
    const key = xIsImpact ? `${im},${l}` : `${l},${im}`;
    const text = data.cellLatex[r]?.[id ?? x] ?? "";
    cells.set(key, [...(cells.get(key) ?? []), text]);
  });
  const textWidth = `${round(cell * 0.9)}\\textheight`;
  for (const [key, items] of cells) {
    const [cx, cy] = key.split(",").map(Number);
    lines.push(
      `\\node[align=center,font=\\footnotesize\\bfseries,text width=${textWidth}] at (${(cx ?? 1) - 0.5},${(cy ?? 1) - 0.5}) {${items.join(", ")}};`,
    );
  }
  xLabels.forEach((label, i) => {
    lines.push(`\\node[anchor=north,font=\\footnotesize] at (${i + 0.5},0) {${label}};`);
  });
  yLabels.forEach((label, j) => {
    lines.push(`\\node[anchor=east,font=\\footnotesize] at (0,${j + 0.5}) {${label}};`);
  });
  lines.push(
    `\\node[anchor=north] at (${levels / 2},-0.45) {${xTitle}};`,
    `\\node[anchor=south,rotate=90] at (-0.55,${levels / 2}) {${yTitle}};`,
    "\\end{tikzpicture}",
  );

  if (id !== undefined) {
    const key = data.rows.map(
      (_, r) => `${data.cellLatex[r]?.[id] ?? ""} — ${data.cellLatex[r]?.[x] ?? ""}`,
    );
    const title = escapeTeX(params["key-title"] ?? words.keyTitle);
    lines.push(
      "",
      `\\par\\smallskip{\\footnotesize\\raggedright\\textbf{${title}}\\par`,
      `${key.join("\\par\n")}\\par}`,
    );
  }
  return lines.join("\n");
}
