import yaml from "js-yaml";
import type { Finding, FrontmatterSpec } from "../sdk/types.js";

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

// Body source-line numbers are preserved because the body is parsed from
// `bodyStart` against the same array.
export function extractFrontmatter(lines: string[]): {
  frontmatter: Record<string, string>;
  bodyStart: number;
} {
  const bodyStart = frontmatterEnd(lines);
  if (bodyStart === 0) return { frontmatter: {}, bodyStart: 0 };
  const parsed = (yaml.load(lines.slice(1, bodyStart - 1).join("\n")) ?? {}) as Record<
    string,
    unknown
  >;
  const frontmatter: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (v !== null && typeof v !== "object") frontmatter[k] = String(v);
  }
  return { frontmatter, bodyStart };
}
