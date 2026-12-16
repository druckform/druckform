import { escapeTeX } from "../../sdk/tex.js";
import type { ChartData, RenderCtx } from "../../sdk/types.js";
import type { ChartParams } from "../render.js";
import { attrNumber } from "../validate.js";
import { cellValue, isTrue, legendOptions, unitSuffix } from "./common.js";
import { seriesColors } from "./palette.js";

const round = (n: number, digits = 4): string =>
  String(Math.round(n * 10 ** digits) / 10 ** digits);
const DONUT_INNER = 0.55;

/** Pie and donut charts in plain TikZ, in a unit circle scaled by `height`. */
export function drawPie(params: ChartParams, data: ChartData, ctx: RenderCtx): string {
  const { x } = data.cols;
  const col = data.cols.y[0] ?? 1;
  const values = data.rows.map((_, r) => cellValue(data, r, col) ?? 0);
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const colors = seriesColors(ctx, values.length, params.colors);
  const donut = isTrue(params.donut);
  const legend = legendOptions(params, values.length, true) !== undefined;
  const unit = unitSuffix(params);
  const radius = (params.height ? (attrNumber(params.height) ?? 0.35) : 0.35) / 2;

  const lines = [
    `\\begin{tikzpicture}[x=${round(radius)}\\textheight,y=${round(radius)}\\textheight]`,
    `\\pgfkeys{/pgf/number format/.cd,${data.numberFormat === "comma" ? "use comma," : ""}1000 sep={}}`,
  ];
  if (params.title) lines.push(`\\node[font=\\bfseries] at (0,1.3) {${escapeTeX(params.title)}};`);
  let angle = 90;
  values.forEach((v, i) => {
    const sweep = (v / total) * 360;
    const start = angle;
    const end = angle - sweep;
    angle = end;
    const c = colors[i] ?? "black";
    const s = round(start);
    const e = round(end);
    lines.push(
      donut
        ? `\\fill[${c}] (${s}:1) arc[start angle=${s}, end angle=${e}, radius=1] -- (${e}:${DONUT_INNER}) arc[start angle=${e}, end angle=${s}, radius=${DONUT_INNER}] -- cycle;`
        : `\\fill[${c}] (0,0) -- (${s}:1) arc[start angle=${s}, end angle=${e}, radius=1] -- cycle;`,
    );
    const mid = (start + end) / 2;
    const cos = Math.cos((mid * Math.PI) / 180);
    const sin = Math.sin((mid * Math.PI) / 180);
    const anchor = Math.abs(cos) < 0.2 ? (sin > 0 ? "south" : "north") : cos > 0 ? "west" : "east";
    const amount = isTrue(params.values)
      ? `\\pgfmathprintnumber{${round(v)}}${unit}`
      : `\\pgfmathprintnumber{${round((v / total) * 100, 1)}}\\,\\%`;
    const category = data.cellLatex[i]?.[x] ?? "";
    const text = legend ? amount : `${category}: ${amount}`;
    lines.push(`\\node[anchor=${anchor},font=\\footnotesize] at (${round(mid)}:1.08) {${text}};`);
  });
  if (legend) {
    const at = params.legend === "below" ? "(-1,-1.35)" : "(1.6,0.85)";
    lines.push(`\\begin{scope}[shift={${at}},x=1em,y=1.5em]`);
    values.forEach((_, i) => {
      lines.push(
        `\\fill[${colors[i] ?? "black"}] (0,${-i}) rectangle ++(0.8,0.6);`,
        `\\node[anchor=west,font=\\footnotesize] at (1,${-i}+0.3) {${data.cellLatex[i]?.[x] ?? ""}};`,
      );
    });
    lines.push("\\end{scope}");
  }
  lines.push("\\end{tikzpicture}");
  return lines.join("\n");
}
