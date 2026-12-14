import path from "node:path";
import type { ASTNode, ComponentBlock, Finding, ParsedDocument } from "../sdk/types.js";

/**
 * Blocks that do not count as a parent for nesting rules: an `include` only wraps the
 * included file's nodes, and `internal`/`draft` are visibility markers.
 */
const TRANSPARENT = new Set(["include", "internal", "draft"]);

/**
 * Errors for `:::landscape` blocks nested inside another component. `visibleDoc` has its
 * nodes already filtered for the profile.
 */
export function landscapeFindings(visibleDoc: ParsedDocument): Finding[] {
  const rootDir = visibleDoc.rootFile ? path.dirname(visibleDoc.rootFile) : undefined;
  const fileOf = (block: ComponentBlock): { file?: string } =>
    rootDir !== undefined && block.sourceFile !== undefined
      ? { file: path.relative(rootDir, block.sourceFile).split(path.sep).join("/") }
      : {};
  const findings: Finding[] = [];

  const walk = (nodes: ASTNode[], parent: string | undefined): void => {
    for (const node of nodes) {
      if (node.type !== "component") continue;
      const { block } = node;
      if (block.name === "landscape" && parent !== undefined) {
        findings.push({
          severity: "error",
          component: "landscape",
          message: `landscape must be at the top level of the document (it is inside '${parent}'); move it to the top level`,
          ...fileOf(block),
          line: block.sourceLine,
        });
      }
      walk(block.children, TRANSPARENT.has(block.name) ? parent : block.name);
    }
  };
  walk(visibleDoc.nodes, undefined);
  return findings;
}
