import path from "node:path";
import { unknownComponentHint } from "../kit/hint.js";
import { walkInline } from "../parse/inline-walk.js";
import {
  isHidden,
  isTodoDirective,
  RESERVED_DIRECTIVES,
  visibilityParams,
} from "../parse/visibility.js";
import type { ASTNode, Finding, ResolvedTemplate, Visibility } from "../sdk/types.js";
import type { Catalog } from "../template/catalog.js";

/** What directive names are looked up in. */
export interface DirectiveScope {
  resolved: ResolvedTemplate;
  catalog: Catalog;
  /** The main document; absent for string input. */
  rootFile?: string;
}

/** Finding location: file relative to the root document (when known) + line in that file. */
export function blockLocation(
  block: { sourceFile?: string; sourceLine: number },
  rootFile: string | undefined,
): Pick<Finding, "file" | "line"> {
  return {
    ...(rootFile !== undefined &&
      block.sourceFile !== undefined && {
        file: path.relative(path.dirname(rootFile), block.sourceFile).split(path.sep).join("/"),
      }),
    line: block.sourceLine,
  };
}

/** The finding for a directive name that no component answers to, or undefined. */
export function unknownComponentFinding(
  name: string,
  { resolved, catalog, rootFile }: DirectiveScope,
  sourceFile: string | undefined,
  location: Pick<Finding, "file" | "line">,
): Finding | undefined {
  if (resolved.components[name]) return undefined;
  // Only the main document's `use:` counts.
  const included = sourceFile !== undefined && sourceFile !== rootFile;
  const hint = unknownComponentHint(
    name,
    catalog,
    resolved,
    included ? "main document" : "document",
  );
  return {
    severity: "error",
    component: name,
    message: `Unknown component '${name}'${hint && `. ${hint}`}`,
    ...location,
  };
}

/**
 * The findings for every unknown component that a render of `visibleNodes` (already
 * filtered for `visibility`) would typeset. Whatever the renderer skips is skipped here
 * too, so a document that renders without the component still does.
 */
export function unknownComponentFindings(
  visibleNodes: ASTNode[],
  scope: DirectiveScope,
  visibility: Visibility,
): Finding[] {
  const { components } = scope.resolved;
  const findings: Finding[] = [];
  const check = (
    name: string,
    sourceFile: string | undefined,
    location: Pick<Finding, "file" | "line">,
  ): void => {
    const finding = unknownComponentFinding(name, scope, sourceFile, location);
    if (finding) findings.push(finding);
  };
  /** Todo content never reaches a client render. */
  const isSkippedTodo = (name: string) =>
    visibility.profile === "client" &&
    (isTodoDirective(name, components) || isTodoDirective(name, components, "todo-summary"));

  const rootDir = scope.rootFile ? path.dirname(scope.rootFile) : undefined;
  const visit = (node: ASTNode): void => {
    if (node.type === "text") {
      walkInline(
        node,
        (token, at) => {
          // An image's alt text is printed as it is written.
          if (token.type === "image") return false;
          const { name, params } = token.meta as { name: string; params: Record<string, string> };
          if (name === "raw" || isSkippedTodo(name)) return false;
          if (isHidden(visibilityParams(name, params, components), visibility)) return false;
          check(name, node.sourceFile, at(rootDir));
          return true;
        },
        ["directive_inline", "image"],
      );
      return;
    }
    const { block } = node;
    if (block.name === "raw" || isSkippedTodo(block.name)) return;
    // A renderer-internal name has its own error in the composer.
    if (!RESERVED_DIRECTIVES.has(block.name) && !block.name.startsWith("block:")) {
      check(block.name, block.sourceFile, blockLocation(block, scope.rootFile));
    }
    block.children.forEach(visit);
  };
  visibleNodes.forEach(visit);
  return findings;
}
