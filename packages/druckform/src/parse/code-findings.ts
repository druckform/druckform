import path from "node:path";
import type MarkdownIt from "markdown-it";
import { codeOptions, INLINE_LANG_RE, parseFenceInfo } from "../code/attrs.js";
import { resolveLanguage } from "../code/languages.js";
import { readCodeFile } from "../code/source.js";
import { markdown } from "../latex/md-to-latex.js";
import type { ASTNode, ComponentBlock, Finding, ParsedDocument } from "../sdk/types.js";
import { type ComponentMap, isTodoDirective, stripEngineAttrs } from "./visibility.js";

type Token = ReturnType<InstanceType<typeof MarkdownIt>["parse"]>[number];

/** Fences that are not code: diagrams are rendered by their own tools. */
const NOT_CODE = new Set(["mermaid", "plantuml"]);

const unknownLanguage = (name: string) =>
  `unknown language '${name}'; the code is printed without colours`;

/**
 * Errors and warnings for code in `visibleDoc` (nodes already filtered for the profile):
 * fence attributes and languages, `::code` files, and inline `{.lang}` spans. A chart's
 * body (its ```csv block) is data, not code, and is skipped.
 */
export function codeFindings(visibleDoc: ParsedDocument, components: ComponentMap): Finding[] {
  const rootDir = visibleDoc.rootFile ? path.dirname(visibleDoc.rootFile) : undefined;
  const rel = (file: string | undefined): { file?: string } =>
    rootDir !== undefined && file !== undefined
      ? { file: path.relative(rootDir, file).split(path.sep).join("/") }
      : {};
  const findings: Finding[] = [];
  const push = (severity: Finding["severity"], message: string, line: number, file?: string) =>
    findings.push({ severity, component: "code", message, ...rel(file), line });

  const inline = (children: Token[], line: number, file?: string) => {
    children.forEach((c, k) => {
      if (c.type !== "code_inline") return;
      const next = children[k + 1];
      const group = next?.type === "text" ? INLINE_LANG_RE.exec(next.content) : null;
      if (group && resolveLanguage(group[1] ?? "") === undefined) {
        push("warning", unknownLanguage(group[1] ?? ""), line, file);
      }
    });
  };

  const visitText = (node: Extract<ASTNode, { type: "text" }>) => {
    for (const t of markdown.parse(node.content, {})) {
      const line = node.sourceLine + (t.map?.[0] ?? 0);
      if (t.type === "inline" && t.children) inline(t.children, line, node.sourceFile);
      if (t.type !== "fence") continue;
      const { language, attrs } = parseFenceInfo(t.info ?? "");
      if (language !== null && NOT_CODE.has(language.toLowerCase())) continue;
      const code = t.content.replace(/\n$/, "");
      const lineCount = code === "" ? 0 : code.split("\n").length;
      const { issues } = codeOptions(attrs, {
        kind: "fence",
        lineCount,
        firstLine: 1,
        hasLines: false,
      });
      for (const issue of issues) push(issue.severity, issue.message, line, node.sourceFile);
      if (language !== null && resolveLanguage(language) === undefined) {
        push("warning", unknownLanguage(language), line, node.sourceFile);
      }
    }
  };

  const checkFile = (block: ComponentBlock) => {
    const params = stripEngineAttrs({
      ...(components[block.name]?.defaults ?? {}),
      ...block.params,
    });
    const at = (severity: Finding["severity"], message: string) =>
      push(severity, message, block.sourceLine, block.sourceFile);
    const read = readCodeFile(block, params, rootDir ?? process.cwd());
    if ("error" in read) {
      at("error", read.error);
      return;
    }
    const { issues } = codeOptions(params, {
      kind: "file",
      lineCount: read.lineCount,
      firstLine: read.firstLine,
      hasLines: params.lines !== undefined,
    });
    for (const issue of issues) at(issue.severity, issue.message);
    if (params.lang !== undefined && resolveLanguage(params.lang) === undefined) {
      at("warning", unknownLanguage(params.lang));
    }
    if (read.langWarning) at("warning", read.langWarning);
  };

  const visit = (nodes: ASTNode[]) => {
    for (const node of nodes) {
      if (node.type === "text") {
        visitText(node);
        continue;
      }
      const { block } = node;
      const entry = components[block.name];
      if (entry?.def.meta.codeData && isTodoDirective(block.name, components, "code")) {
        checkFile(block);
      } else if (!(entry?.def.meta.chartData && isTodoDirective(block.name, components, "chart"))) {
        visit(block.children);
      }
    }
  };
  visit(visibleDoc.nodes);
  return findings;
}
