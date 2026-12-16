// `::include[path]{shift=N}` support: resolves and reads the included file,
// enforces the cycle / depth / missing-file rules, shifts its ATX headings and
// hands the prepared lines back to the parser. Paths in messages and findings
// are relative to the root document's directory.
import fs from "node:fs";
import path from "node:path";
import type { ASTNode, Finding } from "../sdk/types.js";
import {
  FENCE_OPEN_RE,
  closesContainer,
  closesFence,
  rawOpenLength,
  stripHtmlComments,
} from "./comments.js";
import { DocumentError } from "./document-error.js";
import { frontmatterEnd } from "./frontmatter.js";

export const MAX_INCLUDE_DEPTH = 10;

/** State shared by every file of one document. */
export interface IncludeContext {
  rootDir: string;
  /** Absolute paths of the files currently being parsed, root first. */
  stack: string[];
  /** Absolute, unique paths of all files read, in first-include order. */
  files: string[];
  /** First include site (`file:line`, root-relative) of each included file. */
  firstSite: Map<string, string>;
  findings: Finding[];
}

/** What a file being parsed needs to expand its own includes. */
export interface IncludeScope {
  ctx: IncludeContext;
  /** Heading shift already applied to this file's text. */
  shift: number;
}

/** Parses prepared lines of one file (comment- and frontmatter-stripped). */
export type ParseBody = (
  lines: string[],
  bodyStart: number,
  lineMap: number[],
  file: string,
  scope: IncludeScope,
) => ASTNode[];

/** Records a warning for each unterminated `<!--` found while stripping `fileRel`. */
export function warnUnterminated(ctx: IncludeContext, file: string, lines: number[]): void {
  for (const line of lines) {
    ctx.findings.push({
      severity: "warning",
      component: "document",
      message: "unterminated HTML comment",
      file: rel(ctx, file),
      line,
    });
  }
}

export function createIncludeContext(rootFile: string): IncludeContext {
  return {
    rootDir: path.dirname(rootFile),
    stack: [rootFile],
    files: [rootFile],
    firstSite: new Map(),
    findings: [],
  };
}

function rel(ctx: IncludeContext, file: string): string {
  return path.relative(ctx.rootDir, file).split(path.sep).join("/");
}

const ATX_RE = /^( {0,3})(#{1,6})(?=[ \t]|$)/;
const SETEXT_RE = /^ {0,3}(?:=+|-+)\s*$/;
const DIRECTIVE_RE = /^::/;

/**
 * Shifts ATX headings outside fenced code and raw bodies by `shift` levels
 * (clamped to 1…6). Setext headings cannot be shifted; each one found gets a
 * warning when the shift is non-zero.
 */
function shiftHeadings(
  lines: string[],
  bodyStart: number,
  lineMap: number[],
  shift: number,
  fileRel: string,
  findings: Finding[],
): void {
  if (shift === 0) return;
  let fence: string | null = null;
  let raw = 0; // colon count of the open :::raw fence, 0 outside one
  for (let i = bodyStart; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (fence !== null) {
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    if (raw) {
      if (closesContainer(line, raw)) raw = 0;
      continue;
    }
    const open = FENCE_OPEN_RE.exec(line);
    if (open) {
      fence = open[1] ?? "```";
      continue;
    }
    const rawOpen = rawOpenLength(line);
    if (rawOpen !== undefined) {
      raw = rawOpen;
      continue;
    }
    const atx = ATX_RE.exec(line);
    if (atx) {
      const level = Math.min(6, Math.max(1, (atx[2] ?? "").length + shift));
      lines[i] = `${atx[1] ?? ""}${"#".repeat(level)}${line.slice((atx[0] ?? "").length)}`;
      continue;
    }
    const prev = i > bodyStart ? (lines[i - 1] ?? "") : "";
    if (
      SETEXT_RE.test(line) &&
      prev.trim() !== "" &&
      !ATX_RE.test(prev) &&
      !SETEXT_RE.test(prev) &&
      !FENCE_OPEN_RE.test(prev) &&
      !DIRECTIVE_RE.test(prev)
    ) {
      const line1 = lineMap[i - 1] ?? i;
      findings.push({
        severity: "warning",
        component: "include",
        message: `setext heading "${prev.trim()}" at ${fileRel}:${line1} not shifted; use # headings in included files`,
        file: fileRel,
        line: line1,
      });
    }
  }
}

/**
 * Expands one `::include` found at `line` of `fromFile`. Returns the included
 * file's nodes. Throws `DocumentError` for a missing file, a cycle or too much
 * nesting; records warnings in the context.
 */
export function expandInclude(
  scope: IncludeScope | undefined,
  fromFile: string | undefined,
  line: number,
  target: string | undefined,
  params: Record<string, string>,
  parseBody: ParseBody,
): ASTNode[] {
  if (scope === undefined || fromFile === undefined) {
    throw new DocumentError(`include requires a document file (line ${line})`, undefined, line);
  }
  const { ctx } = scope;
  const fromRel = rel(ctx, fromFile);
  const where = `(from ${fromRel}:${line})`;
  if (!target?.trim()) {
    throw new DocumentError(`include: missing file path ${where}`, fromRel, line);
  }
  const ownShift = Number(params.shift ?? 0);
  if (!Number.isInteger(ownShift)) {
    throw new DocumentError(
      `include: shift must be an integer, got "${params.shift}" ${where}`,
      fromRel,
      line,
    );
  }

  const file = path.resolve(path.dirname(fromFile), target.trim());
  const fileRel = rel(ctx, file);
  const onStack = ctx.stack.indexOf(file);
  if (onStack >= 0) {
    const loop = [...ctx.stack.slice(onStack), file].map((f) => rel(ctx, f)).join(" → ");
    throw new DocumentError(`include cycle: ${loop}`, fromRel, line);
  }
  // The stack holds the root plus every open include; one more must stay ≤ max.
  if (ctx.stack.length > MAX_INCLUDE_DEPTH) {
    const chain = [...ctx.stack, file].map((f) => rel(ctx, f)).join(" → ");
    throw new DocumentError(`include depth exceeds ${MAX_INCLUDE_DEPTH} (${chain})`, fromRel, line);
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new DocumentError(`include: ${fileRel} not found ${where}`, fromRel, line);
  }

  if (ctx.files.includes(file)) {
    ctx.findings.push({
      severity: "warning",
      component: "include",
      message: `${fileRel} is included more than once (first at ${ctx.firstSite.get(file) ?? "?"}, again at ${fromRel}:${line})`,
      file: fromRel,
      line,
    });
  } else {
    ctx.files.push(file);
    ctx.firstSite.set(file, `${fromRel}:${line}`);
  }

  const { text, lineMap, unterminated } = stripHtmlComments(fs.readFileSync(file, "utf8"));
  warnUnterminated(ctx, file, unterminated);
  const lines = text.split("\n");
  const bodyStart = frontmatterEnd(lines);
  if (bodyStart > 0) {
    ctx.findings.push({
      severity: "warning",
      component: "include",
      message: `frontmatter of ${fileRel} ignored; only the root document's frontmatter is used`,
      file: fromRel,
      line,
    });
  }
  const shift = scope.shift + ownShift;
  shiftHeadings(lines, bodyStart, lineMap, shift, fileRel, ctx.findings);

  ctx.stack.push(file);
  try {
    return parseBody(lines, bodyStart, lineMap, file, { ctx, shift });
  } finally {
    ctx.stack.pop();
  }
}
