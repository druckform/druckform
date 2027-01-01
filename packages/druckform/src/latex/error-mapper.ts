import path from "node:path";
import type { Finding, SourceMap, SourceMapEntry } from "../sdk/types.js";

// Tectonic log line patterns for errors
const ERROR_LINE_RE = /^(?:error|!).*?(?:line|l\.)\s*(\d+)/im;
const UNDEFINED_RE = /undefined control sequence.*?\\(\w+)/i;

// tectonic: `error: document.tex:42: Undefined control sequence`
const TECTONIC_RE = /^error:\s*[^:\n]*\.tex:(\d+):\s*(.*)$/i;
// classic TeX: `! Message.` followed a few lines later by `l.42 \foo`
const BANG_RE = /^!\s*(.*)$/;
const CONTEXT_RE = /^l\.(\d+)\s?(.*)$/;
const LOOKAHEAD = 12;
// LaTeX finds this where the other environment ends; the mistake is usually where this one begins.
const ENVIRONMENT_RE = /\\begin\{[^}]*\} on input line (\d+) ended by/;

/** Whether the author of the document wrote the LaTeX: in a raw block, or inline in the text. */
function isWritten(entry: SourceMapEntry | undefined): boolean {
  return entry?.componentName === "raw" || entry?.componentName === "text";
}

/** `text` as Tectonic prints it: each byte of a character outside ASCII becomes U+FFFD. */
function damaged(text: string): string {
  return text.replace(/\P{ASCII}/gu, (c) => "\uFFFD".repeat(Buffer.byteLength(c)));
}

/**
 * The text of an error before Tectonic damaged it, from the copy in `texOutput`, or `text`
 * when there is none. TeX breaks its lines after 79 characters, so the copy may take several.
 */
function undamaged(text: string, texOutput: string): string {
  if (!text.includes("\uFFFD")) return text;
  const lines = texOutput.split("\n");
  for (const [i, line] of lines.entries()) {
    let copy = BANG_RE.exec(line)?.[1];
    if (copy === undefined) continue;
    for (let j = i + 1; j < lines.length && damaged(copy).length < text.length; j++) {
      copy += lines[j];
    }
    if (!damaged(copy).startsWith(text)) continue;
    // Without what TeX adds, such as the full stop.
    let original = "";
    let length = 0;
    for (const c of copy) {
      if (length >= text.length) break;
      original += c;
      length += damaged(c).length;
    }
    return original;
  }
  return text;
}

/**
 * The findings for the errors in `log`, which is what Tectonic printed. `texLog` is TeX's own
 * log, which has the text of an error as it was written.
 */
export function mapErrors(
  log: string,
  sourceMap: SourceMap,
  rootDir?: string,
  texLog = "",
): Finding[] {
  const findings: Finding[] = [];
  const lines = log.split("\n");

  const placeOf = (errorLine: number, text: string): SourceMapEntry | undefined => {
    const end = sourceMap.get(errorLine);
    const beginLine = ENVIRONMENT_RE.exec(text)?.[1];
    if (beginLine === undefined) return end;
    const begin = sourceMap.get(Number.parseInt(beginLine, 10));
    // A component or the layout closes what it begins, so here the raw block has an end too many.
    const isStrayEnd = end?.componentName === "raw" && !isWritten(begin);
    return isStrayEnd ? end : begin;
  };

  const add = (errorLine: number, text: string, undefCmd?: string): void => {
    const entry = placeOf(errorLine, text);
    const isUndef = /undefined control sequence/i.test(text);
    const message = isUndef && undefCmd ? `Undefined LaTeX command: \\${undefCmd}` : text.trim();
    findings.push({
      severity: "error",
      component: entry?.componentName ?? "unknown",
      message,
      ...(entry?.sourceLine !== undefined ? { line: entry.sourceLine } : {}),
      ...(entry?.sourceFile && rootDir
        ? { file: path.relative(rootDir, entry.sourceFile).split(path.sep).join("/") }
        : {}),
    });
  };

  // What Tectonic reported, by line of the .tex file.
  const reported: Array<{ texLine: number; text: string }> = [];
  // Tectonic also prints TeX's own output, where the error has a full stop and may be cut off.
  const repeats = (texLine: number, text: string): boolean =>
    reported.some(
      (r) => r.texLine === texLine && r.text.startsWith(damaged(text.replace(/\.$/, ""))),
    );

  // Finds the `l.<N> <source>` context line that follows an error at index `from`.
  const contextAfter = (from: number): { n: number; src: string; at: number } | undefined => {
    for (let j = from + 1; j < Math.min(lines.length, from + 1 + LOOKAHEAD); j++) {
      const m = CONTEXT_RE.exec(lines[j] ?? "");
      if (m) return { n: Number.parseInt(m[1] ?? "0", 10), src: m[2] ?? "", at: j };
      if (BANG_RE.test(lines[j] ?? "")) return undefined;
    }
    return undefined;
  };
  const lastCs = (src: string): string | undefined => [...src.matchAll(/\\(\w+)/g)].pop()?.[1];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";

    const tect = TECTONIC_RE.exec(line);
    if (tect) {
      const ctx = contextAfter(i);
      const texLine = Number.parseInt(tect[1] ?? "0", 10);
      const text = tect[2] ?? line;
      // The printed output is the second choice: only newer versions of Tectonic repeat TeX's.
      add(texLine, undamaged(text, `${texLog}\n${log}`), ctx ? lastCs(ctx.src) : undefined);
      reported.push({ texLine, text });
      continue;
    }

    // Before the single-line form: a number in the message itself may be anything.
    const bang = BANG_RE.exec(line);
    const ctx = bang ? contextAfter(i) : undefined;
    if (bang && ctx) {
      const text = bang[1] ?? line;
      // Only this copy shows which command is undefined.
      const isUndef = /undefined control sequence/i.test(text);
      if (isUndef || !repeats(ctx.n, text)) add(ctx.n, text, lastCs(ctx.src));
      continue;
    }

    // Single-line form: the number is on the same line as the message.
    const lineMatch = ERROR_LINE_RE.exec(line);
    if (lineMatch) {
      const undefMatch = UNDEFINED_RE.exec(line);
      add(Number.parseInt(lineMatch[1] ?? "0", 10), line, undefMatch?.[1]);
    }
  }

  // Deduplicate by message + component + file
  return findings.filter(
    (f, i, arr) =>
      arr.findIndex(
        (g) => g.message === f.message && g.component === f.component && g.file === f.file,
      ) === i,
  );
}

export function summarizeFinding(findings: Finding[]): string {
  const first = findings[0];
  if (!first) return "LaTeX compilation failed";
  const loc = first.line !== undefined ? ` (line ${first.line})` : "";
  return `${first.component}${loc}: ${first.message}`;
}
