import type { ASTNode, Visibility } from "../sdk/types.js";
import { DocumentError } from "./document-error.js";

/** Attributes the engine interprets on any directive; never passed to components. */
export const ENGINE_ATTRS = ["audience", "draft"] as const;

/** Throws a DocumentError when `audience` is present with an unknown value. */
export function assertValidAudience(
  params: Record<string, string>,
  file?: string,
  line?: number,
): void {
  const a = params.audience;
  if (a === undefined || a === "internal" || a === "client" || a === "all") return;
  throw new DocumentError(
    `audience must be 'internal', 'client' or 'all' (got '${a}')`,
    file,
    line,
  );
}

/**
 * Whether a directive is hidden under the given visibility. `reservedName` is the
 * directive name; the reserved `internal` and `draft` blocks behave like the
 * matching attribute.
 */
export function isHidden(
  params: Record<string, string>,
  v: Visibility,
  reservedName?: string,
): boolean {
  const audience = reservedName === "internal" ? "internal" : params.audience;
  if (audience === "internal" && v.profile === "client") return true;
  if (audience === "client" && v.profile === "internal") return true;
  const isDraft =
    reservedName === "draft" || (params.draft !== undefined && params.draft !== "false");
  return isDraft && !v.includeDrafts;
}

/** Copy of the params without the engine attributes. */
export function stripEngineAttrs(params: Record<string, string>): Record<string, string> {
  const out = { ...params };
  for (const key of ENGINE_ATTRS) delete out[key];
  return out;
}

/** New tree without the component blocks hidden under `v`; text nodes are kept. */
export function filterVisible(nodes: ASTNode[], v: Visibility): ASTNode[] {
  const out: ASTNode[] = [];
  for (const node of nodes) {
    if (node.type === "text") {
      out.push(node);
      continue;
    }
    if (isHidden(node.block.params, v, node.block.name)) continue;
    out.push({
      type: "component",
      block: { ...node.block, children: filterVisible(node.block.children, v) },
    });
  }
  return out;
}
