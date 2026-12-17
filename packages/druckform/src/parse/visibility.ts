import type { ASTNode, Finding, ResolvedComponentEntry, Visibility } from "../sdk/types.js";
import { DocumentError } from "./document-error.js";

/** Attributes the engine interprets on any directive; never passed to components. */
export const ENGINE_ATTRS = ["audience", "draft"] as const;

/** Directive names the parser handles itself; never resolved as components. */
export const RESERVED_DIRECTIVES = new Set(["raw", "include", "internal", "draft"]);

/** Resolved components by name, as `ResolvedTemplate.components`. */
export type ComponentMap = Record<string, ResolvedComponentEntry>;

/** The engine attributes a registration's defaults set (e.g. an alias's `audience`). */
export function engineAttrsFrom(
  defaults: Record<string, string> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ENGINE_ATTRS) {
    const value = defaults?.[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * The attributes visibility is decided on: engine attributes from the resolved
 * component's defaults, overridden by the directive's own params. Reserved names
 * and unknown components use the params only.
 */
export function visibilityParams(
  name: string,
  params: Record<string, string>,
  components?: ComponentMap,
): Record<string, string> {
  if (!components || RESERVED_DIRECTIVES.has(name)) return params;
  const entry = components[name];
  if (!entry) return params;
  return { ...engineAttrsFrom(entry.defaults), ...params };
}

/**
 * Whether a directive is the engine-managed `todo` (or `todo-summary` with
 * `which`), by name or by the resolved component's identity, so aliases count.
 */
export function isTodoDirective(
  name: string,
  components?: Record<string, Pick<ResolvedComponentEntry, "def">>,
  which = "todo",
): boolean {
  if (name === which) return true;
  if (!components || RESERVED_DIRECTIVES.has(name)) return false;
  return components[name]?.def.meta.name === which;
}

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

/** Message prefix of the finding for a code fence left open at the end of a file. */
export const UNCLOSED_FENCE_MESSAGE = "unclosed code fence";

/** Message prefix of the finding for a container directive left open at the end of a file. */
export const UNCLOSED_CONTAINER_MESSAGE = "unclosed container";

/**
 * Lint is the delivery gate: an unclosed code fence or container (a warning at parse
 * time) is an error there.
 */
export function escalateUnclosedFences(findings: Finding[]): Finding[] {
  return findings.map((f) =>
    f.component === "document" &&
    (f.message.startsWith(UNCLOSED_FENCE_MESSAGE) ||
      f.message.startsWith(UNCLOSED_CONTAINER_MESSAGE))
      ? { ...f, severity: "error" }
      : f,
  );
}

/** One error finding per resolved component whose defaults carry an invalid `audience`. */
export function invalidAudienceDefaults(components: ComponentMap): Finding[] {
  const out: Finding[] = [];
  for (const [name, entry] of Object.entries(components)) {
    try {
      assertValidAudience(engineAttrsFrom(entry.defaults));
    } catch (err) {
      if (!(err instanceof DocumentError)) throw err;
      out.push({
        severity: "error",
        component: name,
        message: `component '${name}': ${err.message}`,
      });
    }
  }
  return out;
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

/**
 * New tree without the component blocks hidden under `v`; text nodes are kept.
 * With `components`, engine attributes from a component's defaults count, and
 * todo blocks (aliases included) are dropped in the client profile.
 */
export function filterVisible(
  nodes: ASTNode[],
  v: Visibility,
  components?: ComponentMap,
): ASTNode[] {
  const out: ASTNode[] = [];
  for (const node of nodes) {
    if (node.type === "text") {
      out.push(node);
      continue;
    }
    const { name, params } = node.block;
    if (isHidden(visibilityParams(name, params, components), v, name)) continue;
    if (v.profile === "client" && isTodoDirective(name, components)) continue;
    out.push({
      type: "component",
      block: { ...node.block, children: filterVisible(node.block.children, v, components) },
    });
  }
  return out;
}
