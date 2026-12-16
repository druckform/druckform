import fs from "node:fs";
import path from "node:path";
import type { BlockElement, ComponentBlock } from "../sdk/types.js";
import { codeOptions, parseLineRange } from "./attrs.js";
import { highlightBlock } from "./highlight.js";
import { languageFromFile, resolveLanguage } from "./languages.js";

export interface CodeFile {
  /** The printed lines (after `lines`), joined with \n. */
  code: string;
  /** File line number of the first printed line. */
  firstLine: number;
  lineCount: number;
  /** Absolute path. */
  file: string;
  /** highlight.js language, when the code is coloured. */
  lang?: string;
  /** Set when neither `lang` nor the file name tells the language. */
  langWarning?: string;
}

/**
 * Read the file a `::code` directive names: `src` resolves against the directive's file
 * (else `fallbackDir`). The BOM goes, CRLF becomes LF, trailing newlines are not printed;
 * then `lines` selects the excerpt. `params` are the defaults-merged attributes.
 */
export function readCodeFile(
  block: ComponentBlock,
  params: Record<string, string>,
  fallbackDir: string,
): CodeFile | { error: string } {
  const src = params.src;
  if (src === undefined || src.trim() === "") return { error: 'code needs src="file"' };
  const dir = block.sourceFile ? path.dirname(block.sourceFile) : fallbackDir;
  const file = path.resolve(dir, src);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { error: `cannot read '${src}'` };
  }
  text = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "");
  const all = text === "" ? [] : text.split("\n");

  let firstLine = 1;
  let lines = all;
  if (params.lines !== undefined) {
    const range = parseLineRange(params.lines);
    if ("error" in range) return { error: `lines: ${range.error}` };
    const to = range.to ?? all.length;
    if (range.from > all.length || to > all.length) {
      return {
        error: `lines: ${params.lines.trim()} is outside the file (it has ${all.length} lines)`,
      };
    }
    firstLine = range.from;
    lines = all.slice(range.from - 1, to);
  }

  const out: CodeFile = { code: lines.join("\n"), firstLine, lineCount: lines.length, file };
  const named = params.lang !== undefined ? resolveLanguage(params.lang) : languageFromFile(src);
  if (named !== undefined && named !== "plain") out.lang = named;
  if (params.lang === undefined && named === undefined) {
    out.langWarning = `cannot tell the language of '${src}' from its name; set lang=`;
  }
  return out;
}

/** The codeblock element for a `::code` directive (findings stop a render before errors reach here). */
export function codeFileElement(
  block: ComponentBlock,
  params: Record<string, string>,
  fallbackDir: string,
): BlockElement {
  const read = readCodeFile(block, params, fallbackDir);
  if ("error" in read) throw new Error(`code: ${read.error}`);
  const { options } = codeOptions(params, {
    kind: "file",
    lineCount: read.lineCount,
    firstLine: read.firstLine,
    hasLines: params.lines !== undefined,
  });
  return {
    kind: "codeblock",
    language: params.lang ?? null,
    code: read.code,
    highlighted: highlightBlock(read.code, read.lang),
    ...(read.lang !== undefined && { lang: read.lang }),
    attrs: options,
  };
}
