import path from "node:path";
import type Token from "markdown-it/lib/token.mjs";
import { markdown } from "../latex/md-to-latex.js";
import type { ASTNode, Finding, ParsedDocument, ProfileInfo } from "../sdk/types.js";
import { DocumentError } from "./document-error.js";
import {
  type ComponentMap,
  assertValidAudience,
  filterVisible,
  isHidden,
  isTodoDirective,
  visibilityParams,
} from "./visibility.js";

export interface VisibilityFindingOpts {
  /** Report open `todo` directives (client profile only). */
  checkTodos: boolean;
  /** Severity of todo and draft findings: errors in lint, warnings in render. */
  severity: "error" | "warning";
  /** Also report invalid `audience` values on inline directives (lint only). */
  checkAudience?: boolean;
  /**
   * The resolved template's components: todo aliases count as todos, and engine
   * attributes from a component's defaults count for drafts.
   */
  components?: ComponentMap;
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

/** Plain text of a block's children (text nodes' markdown, nested blocks included). */
function blockText(nodes: ASTNode[]): string {
  const parts: string[] = [];
  for (const node of nodes) {
    if (node.type === "component") {
      parts.push(blockText(node.block.children));
      continue;
    }
    for (const t of markdown.parse(node.content, {})) {
      if (t.type === "inline") parts.push(plainText(t.children));
    }
  }
  return parts.filter((x) => x !== "").join(" ");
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

  const { components } = opts;
  const reportTodos = opts.checkTodos && p.name === "client";
  const todoFinding = (text: string, who: string | undefined, loc: Location): Finding => ({
    severity: opts.severity,
    component: "todo",
    message: `open todo: ${text}${who ? ` (${who})` : ""}`,
    ...loc,
  });

  // Unfiltered walk: todos and bad audiences count in hidden containers and includes too.
  const walkAll = (nodes: ASTNode[]): void => {
    for (const node of nodes) {
      if (node.type === "component") {
        const { block } = node;
        if (reportTodos && isTodoDirective(block.name, components)) {
          findings.push(
            todoFinding(blockText(block.children), block.params.who, blockLocation(block, rootDir)),
          );
        }
        walkAll(block.children);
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
        if (reportTodos && isTodoDirective(meta.name, components)) {
          findings.push(todoFinding(plainText(token.children), meta.params.who, at(rootDir)));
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
          const draft = visibilityParams(block.name, block.params, components).draft;
          const isDraft = block.name === "draft" || (draft !== undefined && draft !== "false");
          if (isDraft) {
            findings.push(draftFinding(blockLocation(block, rootDir)));
            continue;
          }
          walkDrafts(block.children);
          continue;
        }
        walkInline(node, (token, at) => {
          const meta = token.meta as { name: string; params: Record<string, string> };
          const params = visibilityParams(meta.name, meta.params, components);
          // Hidden inline content is not rendered, so it is not rendered draft content.
          if (isHidden(params, { profile: "client", includeDrafts: true })) return false;
          const d = params.draft;
          if (d !== undefined && d !== "false") {
            findings.push(draftFinding(at(rootDir)));
            return false;
          }
          return true;
        });
      }
    };
    walkDrafts(filterVisible(doc.nodes, { profile: "client", includeDrafts: true }, components));
  }
  return findings;
}
