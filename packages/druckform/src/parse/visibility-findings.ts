import path from "node:path";
import type Token from "markdown-it/lib/token.mjs";
import { markdown } from "../latex/md-to-latex.js";
import type { ASTNode, Finding, ParsedDocument, ProfileInfo } from "../sdk/types.js";
import { DocumentError } from "./document-error.js";
import { assertValidAudience, filterVisible, isHidden } from "./visibility.js";

export interface VisibilityFindingOpts {
  /** Report open `todo` directives (client profile only). */
  checkTodos: boolean;
  /** Severity of todo and draft findings: errors in lint, warnings in render. */
  severity: "error" | "warning";
  /** Also report invalid `audience` values on inline directives (lint only). */
  checkAudience?: boolean;
}

type Location = { file?: string; line: number };

/** Plain text of inline tokens, directive children included. */
function plainText(tokens: Token[] | null): string {
  let out = "";
  for (const t of tokens ?? []) {
    if (t.type === "directive_inline") out += plainText(t.children);
    else if (t.type === "softbreak" || t.type === "hardbreak") out += " ";
    else if (t.type === "text" || t.type === "code_inline") out += t.content;
    else if (t.children) out += plainText(t.children);
  }
  return out.trim();
}

/**
 * Visits every inline directive of a text node's markdown. `line` is the text node's
 * `sourceLine` plus the enclosing block token's `map[0]`. Fenced code is a `fence`
 * token without inline children, so literal directive syntax in it is never visited.
 */
function walkInline(
  node: Extract<ASTNode, { type: "text" }>,
  visit: (token: Token, at: (rootDir: string | undefined) => Location) => boolean,
): void {
  const walk = (tokens: Token[], blockLine: number): void => {
    for (const t of tokens) {
      if (t.type !== "directive_inline") continue;
      const at = (rootDir: string | undefined): Location => ({
        ...(rootDir !== undefined &&
          node.sourceFile !== undefined && {
            file: path.relative(rootDir, node.sourceFile).split(path.sep).join("/"),
          }),
        line: node.sourceLine + blockLine,
      });
      if (visit(t, at) === false) continue;
      if (t.children) walk(t.children, blockLine);
    }
  };
  for (const block of markdown.parse(node.content, {})) {
    if (block.type === "inline" && block.children) walk(block.children, block.map?.[0] ?? 0);
  }
}

function blockLocation(
  block: { sourceFile?: string; sourceLine: number },
  rootDir: string | undefined,
): Location {
  return {
    ...(rootDir !== undefined &&
      block.sourceFile !== undefined && {
        file: path.relative(rootDir, block.sourceFile).split(path.sep).join("/"),
      }),
    line: block.sourceLine,
  };
}

/** Open todos, client drafts and invalid inline audiences, as findings. */
export function visibilityFindings(
  doc: ParsedDocument,
  p: ProfileInfo,
  opts: VisibilityFindingOpts,
): Finding[] {
  const findings: Finding[] = [];
  const rootDir = doc.rootFile ? path.dirname(doc.rootFile) : undefined;

  // Unfiltered walk: todos and bad audiences count in hidden containers and includes too.
  const walkAll = (nodes: ASTNode[]): void => {
    for (const node of nodes) {
      if (node.type === "component") {
        walkAll(node.block.children);
        continue;
      }
      walkInline(node, (token, at) => {
        const meta = token.meta as { name: string; params: Record<string, string> };
        if (opts.checkAudience) {
          try {
            assertValidAudience(meta.params);
          } catch (err) {
            if (!(err instanceof DocumentError)) throw err;
            findings.push({
              severity: "error",
              component: meta.name,
              message: err.message,
              ...at(rootDir),
            });
          }
        }
        if (opts.checkTodos && p.name === "client" && meta.name === "todo") {
          const text = plainText(token.children);
          const who = meta.params.who;
          findings.push({
            severity: opts.severity,
            component: "todo",
            message: `open todo: ${text}${who ? ` (${who})` : ""}`,
            ...at(rootDir),
          });
        }
        return true;
      });
    }
  };
  walkAll(doc.nodes);

  if (p.name === "client" && p.includeDrafts) {
    const draftFinding = (loc: Location): Finding => ({
      severity: opts.severity,
      component: "draft",
      message: "draft content rendered in the client profile",
      ...loc,
    });
    const walkDrafts = (nodes: ASTNode[]): void => {
      for (const node of nodes) {
        if (node.type === "component") {
          const { block } = node;
          const isDraft =
            block.name === "draft" ||
            (block.params.draft !== undefined && block.params.draft !== "false");
          if (isDraft) {
            findings.push(draftFinding(blockLocation(block, rootDir)));
            continue;
          }
          walkDrafts(block.children);
          continue;
        }
        walkInline(node, (token, at) => {
          const meta = token.meta as { params: Record<string, string> };
          // Hidden inline content is not rendered, so it is not rendered draft content.
          if (isHidden(meta.params, { profile: "client", includeDrafts: true })) return false;
          const d = meta.params.draft;
          if (d !== undefined && d !== "false") {
            findings.push(draftFinding(at(rootDir)));
            return false;
          }
          return true;
        });
      }
    };
    walkDrafts(filterVisible(doc.nodes, { profile: "client", includeDrafts: true }));
  }
  return findings;
}
