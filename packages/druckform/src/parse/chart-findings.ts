import path from "node:path";
import { readChartSource } from "../chart/source.js";
import { validateChart } from "../chart/validate.js";
import { documentSettings } from "../latex/document-settings.js";
import type { ASTNode, ComponentBlock, Finding, ParsedDocument } from "../sdk/types.js";
import { type ComponentMap, isTodoDirective, stripEngineAttrs } from "./visibility.js";

/** Defaults-merged attributes of a chart block (engine attributes removed). */
export function chartParams(
  block: ComponentBlock,
  components: ComponentMap,
): Record<string, string> {
  return stripEngineAttrs({ ...(components[block.name]?.defaults ?? {}), ...block.params });
}

/**
 * Errors and warnings for every chart in `visibleDoc` (nodes already filtered for the
 * profile): a chart implementation that cannot take chart data, unreadable or invalid
 * data, unknown colour tokens (when `colorTokens` is given) and a caption inside a figure.
 * `frontmatter` is the defaults-applied frontmatter (for `lang` and `numberformat`).
 */
export function chartFindings(
  visibleDoc: ParsedDocument,
  components: ComponentMap,
  frontmatter: Record<string, string>,
  colorTokens?: Set<string>,
): Finding[] {
  const rootDir = visibleDoc.rootFile ? path.dirname(visibleDoc.rootFile) : undefined;
  const rel = (file: string | undefined): { file?: string } =>
    rootDir !== undefined && file !== undefined
      ? { file: path.relative(rootDir, file).split(path.sep).join("/") }
      : {};
  const { numberFormat } = documentSettings(frontmatter);
  const lang = frontmatter.lang;
  const findings: Finding[] = [];

  const check = (block: ComponentBlock, inFigure: boolean): void => {
    const push = (severity: Finding["severity"], message: string, line: number, file?: string) =>
      findings.push({
        severity,
        component: "chart",
        message,
        ...rel(file ?? block.sourceFile),
        line,
      });
    const entry = components[block.name];
    if (entry && !entry.def.meta.chartData) {
      push(
        "error",
        "the 'chart' component must be a TypeScript component that accepts chart data",
        block.sourceLine,
      );
      return;
    }
    const params = chartParams(block, components);
    if (inFigure && params.caption) {
      push(
        "error",
        "chart with its own caption inside a figure: remove one caption",
        block.sourceLine,
      );
    }
    if (colorTokens && params.colors) {
      for (const name of params.colors.split(",").map((c) => c.trim())) {
        if (name !== "" && !colorTokens.has(name)) {
          push("error", `colors: no colour token '${name}' in the style`, block.sourceLine);
        }
      }
    }
    const src = readChartSource(block, params, rootDir ?? process.cwd());
    if ("error" in src) {
      push("error", src.error, src.line, src.file);
      return;
    }
    for (const issue of validateChart(params, src, { numberFormat, ...(lang && { lang }) })) {
      push(issue.severity, issue.message, issue.line, issue.file);
    }
  };

  const walk = (nodes: ASTNode[], inFigure: boolean): void => {
    for (const node of nodes) {
      if (node.type !== "component") continue;
      const { block } = node;
      if (isTodoDirective(block.name, components, "chart")) {
        check(block, inFigure);
        continue;
      }
      walk(block.children, inFigure || isTodoDirective(block.name, components, "figure"));
    }
  };
  walk(visibleDoc.nodes, false);
  return findings;
}
