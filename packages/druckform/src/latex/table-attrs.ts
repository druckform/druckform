import { parseDirectiveAttributes } from "../parse/directive-attrs.js";
import type { TableAttrs } from "../sdk/types.js";

export type { TableAttrs };

export interface TableAttrProblem {
  severity: "error" | "warning";
  message: string;
}

const KNOWN = new Set(["caption", "id", "widths", "class"]);

/** Raw `{…}` content (without braces) when `inlineContent`, trimmed, is exactly one brace block; else undefined. */
export function attrLineContent(inlineContent: string): string | undefined {
  const s = inlineContent.trim();
  if (!s.startsWith("{") || !s.endsWith("}")) return undefined;
  const inner = s.slice(1, -1);
  let depth = 0;
  let quote: string | null = null;
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth < 0) return undefined;
    }
  }
  return depth === 0 ? inner : undefined;
}

/** Validates raw attributes against the table's column count. `caption` stays raw Markdown here. */
export function readTableAttrs(
  raw: string,
  columns: number,
): { attrs: TableAttrs; problems: TableAttrProblem[] } {
  const parsed = parseDirectiveAttributes(raw);
  const problems: TableAttrProblem[] = [];
  const attrs: TableAttrs = { classes: parsed.class ? parsed.class.split(/\s+/) : [] };
  if (parsed.caption !== undefined) attrs.caption = parsed.caption;
  if (parsed.id !== undefined) attrs.id = parsed.id;
  if (parsed.widths !== undefined) {
    const parts = parsed.widths.split(",").map((p) => p.trim());
    const nums = parts.map((p) => (/^\d+(\.\d+)?$/.test(p) ? Number(p) : Number.NaN));
    if (nums.some((n) => !(n > 0))) {
      problems.push({
        severity: "error",
        message: `widths must be positive numbers: '${parsed.widths}'`,
      });
    } else if (nums.length !== columns) {
      problems.push({
        severity: "error",
        message: `widths has ${nums.length} values but the table has ${columns} columns`,
      });
    } else {
      attrs.widths = nums;
    }
  }
  if (attrs.id !== undefined && attrs.caption === undefined) {
    problems.push({
      severity: "warning",
      message: `table id '${attrs.id}' has no caption, so it has no number to reference`,
    });
  }
  for (const key of Object.keys(parsed)) {
    if (!KNOWN.has(key)) {
      problems.push({ severity: "warning", message: `unknown table attribute '${key}'` });
    }
  }
  return { attrs, problems };
}

/** True for cells that read as a number, optionally with a unit/currency: `82,0 %`, `1.234`, `-5`, `268 T€`. */
export function isNumericCell(text: string): boolean {
  return /^[+\-−]?\d(?:[\d.,']|[ \u2009\u202F\u00A0](?=\d))*(\s?[^\d\s]{1,4})?$/u.test(text.trim());
}
