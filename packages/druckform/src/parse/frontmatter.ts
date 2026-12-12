import yaml from "js-yaml";
import type { Finding, FrontmatterSpec, FrontmatterValue } from "../sdk/types.js";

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

const NULLS = new Set(["", "null", "Null", "NULL", "~"]);
const TRUES = new Set(["true", "True", "TRUE"]);
const FALSES = new Set(["false", "False", "FALSE"]);

// Normalises a FAILSAFE-parsed tree: booleans to "true"/"false", nulls removed
// (undefined). Everything else stays the string as written.
function normalise(v: unknown): FrontmatterValue | undefined {
  if (typeof v === "string") {
    if (NULLS.has(v)) return undefined;
    if (TRUES.has(v)) return "true";
    if (FALSES.has(v)) return "false";
    return v;
  }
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
export function extractFrontmatter(lines: string[]): {
  frontmatter: Record<string, string>;
  frontmatterData: Record<string, FrontmatterValue>;
  bodyStart: number;
} {
  const bodyStart = frontmatterEnd(lines);
  if (bodyStart === 0) return { frontmatter: {}, frontmatterData: {}, bodyStart: 0 };
  const parsed = yaml.load(lines.slice(1, bodyStart - 1).join("\n"), {
    schema: yaml.FAILSAFE_SCHEMA,
  });
  const frontmatter: Record<string, string> = {};
  const frontmatterData: Record<string, FrontmatterValue> = {};
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const [k, raw] of Object.entries(parsed)) {
      const v = normalise(raw);
      if (v === undefined) continue;
      frontmatterData[k] = v;
      if (typeof v === "string") frontmatter[k] = v;
      else if (Array.isArray(v) && v.every((x) => typeof x === "string")) {
        frontmatter[k] = v.join(", ");
      }
    }
  }
  return { frontmatter, frontmatterData, bodyStart };
}
