import path from "node:path";
import type Token from "markdown-it/lib/token.mjs";
import { markdown } from "../latex/md-to-latex.js";
import type { ASTNode } from "../sdk/types.js";

export type Location = { file?: string; line: number };

/**
 * Visits the inline tokens of a text node's markdown whose type is in `types`
 * (inline directives by default), descending into directive children. `line` is the
 * text node's `sourceLine` plus the enclosing block token's `map[0]`. Fenced code is a
 * `fence` token without inline children, so literal syntax in it is never visited.
 * Returning `false` from `visit` skips the token's children.
 */
export function walkInline(
  node: Extract<ASTNode, { type: "text" }>,
  visit: (token: Token, at: (rootDir: string | undefined) => Location) => boolean,
  types: readonly string[] = ["directive_inline"],
): void {
  const walk = (tokens: Token[], blockLine: number): void => {
    for (const t of tokens) {
      if (types.includes(t.type)) {
        const at = (rootDir: string | undefined): Location => ({
          ...(rootDir !== undefined &&
            node.sourceFile !== undefined && {
              file: path.relative(rootDir, node.sourceFile).split(path.sep).join("/"),
            }),
          line: node.sourceLine + blockLine,
        });
        if (visit(t, at) === false) continue;
      }
      if (t.children) walk(t.children, blockLine);
    }
  };
  for (const block of markdown.parse(node.content, {})) {
    if (block.type === "inline" && block.children) walk(block.children, block.map?.[0] ?? 0);
  }
}
