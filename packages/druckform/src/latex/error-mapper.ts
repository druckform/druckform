import path from "node:path";
import type { Finding, SourceMap } from "../sdk/types.js";

// Tectonic log line patterns for errors
const ERROR_LINE_RE = /^(?:error|!).*?(?:line|l\.)\s*(\d+)/im;
const UNDEFINED_RE = /undefined control sequence.*?\\(\w+)/i;

// tectonic: `error: document.tex:42: Undefined control sequence`
const TECTONIC_RE = /^error:\s*[^:\n]*\.tex:(\d+):\s*(.*)$/i;
// classic TeX: `! Message.` followed a few lines later by `l.42 \foo`
const BANG_RE = /^!\s*(.*)$/;
const CONTEXT_RE = /^l\.(\d+)\s?(.*)$/;
const LOOKAHEAD = 12;

export function mapErrors(log: string, sourceMap: SourceMap, rootDir?: string): Finding[] {
  const findings: Finding[] = [];
  const lines = log.split("\n");

  const add = (texLine: number, text: string, undefCmd?: string): void => {
    const entry = sourceMap.get(texLine);
    const isUndef = /undefined control sequence/i.test(text);
    const message = isUndef && undefCmd ? `Undefined LaTeX command: \\${undefCmd}` : text.trim();
    findings.push({
      severity: "error",
      component: entry?.componentName ?? "unknown",
      message,
      ...(entry !== undefined ? { line: entry.sourceLine } : {}),
      ...(entry?.sourceFile && rootDir
        ? { file: path.relative(rootDir, entry.sourceFile).split(path.sep).join("/") }
        : {}),
    });
  };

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
      add(Number.parseInt(tect[1] ?? "0", 10), tect[2] ?? line, ctx ? lastCs(ctx.src) : undefined);
      continue;
    }

    // Single-line form: the number is on the same line as the message.
    const lineMatch = ERROR_LINE_RE.exec(line);
    if (lineMatch) {
      const undefMatch = UNDEFINED_RE.exec(line);
      add(Number.parseInt(lineMatch[1] ?? "0", 10), line, undefMatch?.[1]);
      continue;
    }

    const bang = BANG_RE.exec(line);
    if (bang) {
      const ctx = contextAfter(i);
      if (ctx) add(ctx.n, bang[1] ?? line, lastCs(ctx.src));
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
