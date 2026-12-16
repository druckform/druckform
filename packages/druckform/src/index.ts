export { escapeTeX, Tex, raw, RawTeX, sanitizeLabelId } from "./sdk/tex.js";
export { emptyGlossaryView } from "./latex/glossary-view.js";
export { resolveAssetPath } from "./sdk/asset-path.js";
export { tokenRef } from "./sdk/token-ref.js";
export { parseChartNumber } from "./chart/numbers.js";
export { renderChart, type ChartParams } from "./chart/render.js";
export { CHART_PREAMBLE } from "./chart/draw/palette.js";
export { z } from "zod";
export type {
  Finding,
  FrontmatterValue,
  Profile,
  ProfileInfo,
  Visibility,
  RenderCtx,
  GlossaryEntry,
  GlossaryView,
  Component,
  BlockElement,
  DocumentLayout,
  ChartData,
  ChartColumns,
  NumberFormat,
  ComponentDef,
  ComponentMeta,
  ResolvedTemplate,
  StyleConfig,
  StyleTokens,
  LintContract,
  RenderContract,
  TemplatesContract,
  ComponentsContract,
} from "./sdk/types.js";
