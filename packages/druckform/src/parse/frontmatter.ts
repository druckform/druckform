import yaml from "js-yaml";
import type { Finding, FrontmatterSpec, FrontmatterValue } from "../sdk/types.js";
import { DocumentError } from "./document-error.js";

/** Returns an error finding for each required frontmatter key that is missing. */
export function validateFrontmatter(
  spec: FrontmatterSpec,
  values: Record<string, string>,
): Finding[] {
  const findings: Finding[] = [];
  for (const [key, field] of Object.entries(spec)) {
    if (field.required && values[key] === undefined) {
      findings.push({
        severity: "error",
        component: "frontmatter",
        message: `Missing required frontmatter '${key}'`,
      });
    }
  }
  return findings;
}

/** Merges schema defaults under the provided values (values win). */
export function applyFrontmatterDefaults(
  spec: FrontmatterSpec | undefined,
  values: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, field] of Object.entries(spec ?? {})) {
    if (field.default !== undefined) out[key] = field.default;
  }
  return { ...out, ...values };
}

// Detects a leading `---` … `---` YAML frontmatter block. Only a `---` on the
// very first line with a later closing `---` counts; otherwise the leading `---`
// is ordinary content (e.g. a GFM horizontal rule). Returns the index of the
// first body line (0 when there is no frontmatter).
export function frontmatterEnd(lines: string[]): number {
  if (lines[0]?.trim() !== "---") return 0;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]?.trim() === "---") return i + 1;
  }
  return 0;
}

/** Defaults fill keys absent from `values`; present keys win. */
export function applyFrontmatterDataDefaults(
  spec: FrontmatterSpec | undefined,
  values: Record<string, FrontmatterValue>,
): Record<string, FrontmatterValue> {
  const out: Record<string, FrontmatterValue> = {};
  for (const [key, field] of Object.entries(spec ?? {})) {
    if (field.default !== undefined) out[key] = field.default;
  }
  return { ...out, ...values };
}

// FAILSAFE keeps every scalar a string; the null and bool resolvers are added
// back as implicit types, which js-yaml applies to plain (unquoted) scalars
// only, so quoted values stay exactly as written.
// (@types/js-yaml omits the runtime `types` export, hence the cast.)
const yamlTypes = (yaml as unknown as { types: Record<"null" | "bool", yaml.Type> }).types;
export const FRONTMATTER_SCHEMA = yaml.FAILSAFE_SCHEMA.extend({
  implicit: [yamlTypes.null, yamlTypes.bool],
});

// Normalises a parsed tree: booleans to "true"/"false", nulls removed
// (undefined). Everything else stays the string as written.
function normalise(v: unknown): FrontmatterValue | undefined {
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (Array.isArray(v)) {
    return v.map(normalise).filter((x): x is FrontmatterValue => x !== undefined);
  }
  if (v !== null && typeof v === "object") {
    const out: { [key: string]: FrontmatterValue } = {};
    for (const [k, x] of Object.entries(v)) {
      const n = normalise(x);
      if (n !== undefined) out[k] = n;
    }
    return out;
  }
  return undefined;
}

// Body source-line numbers are preserved because the body is parsed from
// `bodyStart` against the same array. Values are read with the FAILSAFE schema
// so numbers and dates stay exactly as written (`1.10` is not `1.1`).
// Malformed YAML becomes a DocumentError (file and source line), which lint and
// render already report as a finding; a raw YAMLException would crash the CLI.
export function extractFrontmatter(
  lines: string[],
  where: { file?: string; srcLine?: (idx: number) => number } = {},
): {
  frontmatter: Record<string, string>;
  frontmatterData: Record<string, FrontmatterValue>;
  bodyStart: number;
} {
  const bodyStart = frontmatterEnd(lines);
  if (bodyStart === 0) return { frontmatter: {}, frontmatterData: {}, bodyStart: 0 };
  let parsed: unknown;
  try {
    parsed = yaml.load(lines.slice(1, bodyStart - 1).join("\n"), { schema: FRONTMATTER_SCHEMA });
  } catch (e) {
    if (!(e instanceof yaml.YAMLException)) throw e;
    // The YAML text starts at index 1 (after the opening `---`).
    const idx = (e.mark?.line ?? 0) + 1;
    const line = where.srcLine ? where.srcLine(idx) : idx + 1;
    throw new DocumentError(`frontmatter is not valid YAML: ${e.reason}`, where.file, line);
  }
  const frontmatter: Record<string, string> = {};
  const frontmatterData: Record<string, FrontmatterValue> = {};
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const [k, raw] of Object.entries(parsed)) {
      const v = normalise(raw);
      if (v === undefined) continue;
      frontmatterData[k] = v;
      if (typeof v === "string") frontmatter[k] = v;
      else if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string")) {
        frontmatter[k] = v.join(", ");
      }
    }
  }
  return { frontmatter, frontmatterData, bodyStart };
}
