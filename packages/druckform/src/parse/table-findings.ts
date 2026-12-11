import path from "node:path";
import { markdown } from "../latex/md-to-latex.js";
import { attrLineContent, readTableAttrs } from "../latex/table-attrs.js";
import { sanitizeLabelId } from "../sdk/tex.js";
import type { ASTNode, Finding, ParsedDocument } from "../sdk/types.js";
import { walkInline } from "./inline-walk.js";
import { type ComponentMap, isTodoDirective } from "./visibility.js";

type Text = Extract<ASTNode, { type: "text" }>;

/** Header cells of the table opened at `open`; the emitter's column count. */
function columnCount(tokens: ReturnType<typeof markdown.parse>, open: number): number {
  let n = 0;
  for (let i = open + 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t?.type === "th_open") n++;
    else if (t?.type === "thead_close" || t?.type === "table_close") break;
  }
  return n;
}

/**
 * Problems in table attribute lines (errors/warnings) and `ref` of kind `tab` whose target
 * is not a table id in the visible tree (warnings). `visibleDoc` has its nodes already
 * filtered for the profile.
 */
export function tableFindings(visibleDoc: ParsedDocument, components?: ComponentMap): Finding[] {
  const rootDir = visibleDoc.rootFile ? path.dirname(visibleDoc.rootFile) : undefined;
  const findings: Finding[] = [];
  const ids = new Set<string>();
  const refs: Array<{ target: string; at: { file?: string; line: number } }> = [];
  const fileOf = (node: Text): { file?: string } =>
    rootDir !== undefined && node.sourceFile !== undefined
      ? { file: path.relative(rootDir, node.sourceFile).split(path.sep).join("/") }
      : {};

  const walkNodes = (nodes: ASTNode[]): void => {
    for (const node of nodes) {
      if (node.type === "component") {
        walkNodes(node.block.children);
        continue;
      }
      if (node.type !== "text") continue;
      const tokens = markdown.parse(node.content, {});
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i]?.type !== "table_open") continue;
        let close = i;
        while (close < tokens.length && tokens[close]?.type !== "table_close") close++;
        const para = tokens[close + 1];
        if (para?.type !== "paragraph_open") continue;
        const raw = attrLineContent(tokens[close + 2]?.content ?? "");
        if (raw === undefined) continue;
        const { attrs, problems } = readTableAttrs(raw, columnCount(tokens, i));
        if (attrs.id !== undefined) ids.add(sanitizeLabelId(attrs.id));
        for (const p of problems) {
          findings.push({
            severity: p.severity,
            component: "table",
            message: p.message,
            ...fileOf(node),
            line: node.sourceLine + (para.map?.[0] ?? 0),
          });
        }
      }
      walkInline(
        node,
        (token, at) => {
          const meta = token.meta as {
            name: string;
            params: Record<string, string>;
            content?: string;
          };
          if (isTodoDirective(meta.name, components, "ref")) {
            const kind = { ...components?.[meta.name]?.defaults, ...meta.params }.kind;
            if (kind === "tab") refs.push({ target: meta.content ?? "", at: at(rootDir) });
          }
          return true;
        },
        ["directive_inline"],
      );
    }
  };
  walkNodes(visibleDoc.nodes);

  for (const { target, at } of refs) {
    if (!ids.has(sanitizeLabelId(target.trim()))) {
      findings.push({
        severity: "warning",
        component: "ref",
        message: `unresolved table reference: ${target}`,
        ...at,
      });
    }
  }
  return findings;
}
