import type { RenderCtx } from "../../sdk/types.js";

/** Okabe–Ito: distinguishable with colour-vision deficiencies and in greyscale. */
const FALLBACK = ["0072B2", "E69F00", "009E73", "CC79A7", "56B4E9", "D55E00", "F0E442", "000000"];

/** Fixed colours the charts fall back to; defined once by the chart preamble. */
export const CHART_PREAMBLE = [
  // Same options as block:image, which loads it too: different options would clash.
  "\\usepackage[export]{adjustbox}",
  "\\usepackage{pgfplots}",
  "\\pgfplotsset{compat=1.18}",
  "\\usepgfplotslibrary{polar}",
  ...FALLBACK.map((hex, i) => `\\definecolor{druckChartFallback${i + 1}}{HTML}{${hex}}`),
  // Light enough that black item IDs stay readable on every cell.
  "\\definecolor{druckRiskLowFallback}{HTML}{81C784}",
  "\\definecolor{druckRiskMidFallback}{HTML}{FFE082}",
  "\\definecolor{druckRiskHighFallback}{HTML}{E57373}",
].join("\n");

/** The xcolor name of colour token `name`, or undefined when the style lacks it. */
export function tokenColor(ctx: RenderCtx, name: string): string | undefined {
  try {
    return ctx.color(name);
  } catch {
    return undefined;
  }
}

/**
 * `count` series colours: `colors=` tokens in order when given, else token `chartN` for
 * series N, else the fallback palette (led by `accent` when the style has it).
 */
export function seriesColors(ctx: RenderCtx, count: number, override?: string): string[] {
  if (override) {
    const names = override
      .split(",")
      .map((c) => c.trim())
      .filter((c) => c !== "");
    return Array.from({ length: count }, (_, i) => ctx.color(names[i % names.length] ?? ""));
  }
  const accent = tokenColor(ctx, "accent");
  const fallback = [
    ...(accent ? [accent] : []),
    ...FALLBACK.map((_, i) => `druckChartFallback${i + 1}`),
  ];
  return Array.from(
    { length: count },
    (_, i) => tokenColor(ctx, `chart${i + 1}`) ?? fallback[i % fallback.length] ?? "black",
  );
}
