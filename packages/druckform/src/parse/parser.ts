import fs from "node:fs";
import path from "node:path";
import type { ASTNode, Finding, ParsedDocument } from "../sdk/types.js";
import { FENCE_OPEN_RE, closesFence, stripHtmlComments } from "./comments.js";
import { parseDirectiveAttributes } from "./directive-attrs.js";
import { extractFrontmatter } from "./frontmatter.js";
import {
  type IncludeScope,
  createIncludeContext,
  expandInclude,
  warnUnterminated,
} from "./include.js";
import { UNCLOSED_FENCE_MESSAGE, assertValidAudience } from "./visibility.js";

export { RESERVED_DIRECTIVES } from "./visibility.js";

// Container: three colons, tight name, optional {attrs}. Closed by a `:::` line.
const CONTAINER_OPEN_RE = /^:::([A-Za-z][\w-]*)\s*(?:\{([^}]*)\})?\s*$/;
const CONTAINER_CLOSE_RE = /^:::\s*$/;
// Leaf: two colons, tight name, optional [content], optional {attrs}, own line.
const LEAF_RE = /^::([A-Za-z][\w-]*)(?:\[([^\]]*)\])?\s*(?:\{([^}]*)\})?\s*$/;

// Obsidian-style embeds of Markdown files, treated as `::include[<target>]`.
const WIKI_EMBED_RE = /^!\[\[([^\]|#]+)\]\]\s*$/;
const IMAGE_EMBED_RE = /^!\[[^\]]*\]\(([^)\s]+\.md)\)\s*$/;

// Include target of an embed line, or undefined when the line is not one.
function embedTarget(line: string): string | undefined {
  const wiki = WIKI_EMBED_RE.exec(line)?.[1]?.trim();
  if (wiki) {
    const ext = path.extname(wiki);
    if (ext === "") return `${wiki}.md`;
    return ext === ".md" ? wiki : undefined;
  }
  return IMAGE_EMBED_RE.exec(line)?.[1];
}

/** Warning for a fenced code block still open at the end of its file. */
function unclosedFenceFinding(line: number, file: string | undefined): Finding {
  return {
    severity: "warning",
    component: "document",
    message: `${UNCLOSED_FENCE_MESSAGE} (opened at line ${line})`,
    ...(file !== undefined && { file }),
    line,
  };
}

export function parseDocument(filePath: string): ParsedDocument {
  const rootFile = path.resolve(filePath);
  const ctx = createIncludeContext(rootFile);
  const { text, lineMap, unterminated } = stripHtmlComments(fs.readFileSync(rootFile, "utf8"));
  warnUnterminated(ctx, rootFile, unterminated);
  const lines = text.split("\n");
  const { frontmatter, frontmatterData, bodyStart } = extractFrontmatter(lines, {
    file: path.basename(rootFile),
    srcLine: (idx) => lineMap[idx] ?? idx + 1,
  });
  const [nodes] = parseLines(lines, bodyStart, lineMap, rootFile, { ctx, shift: 0 });
  return {
    nodes,
    frontmatter,
    frontmatterData,
    rootFile,
    files: ctx.files,
    findings: ctx.findings,
  };
}

export function parseMarkdownString(content: string): ParsedDocument {
  const { text, lineMap, unterminated } = stripHtmlComments(content);
  const lines = text.split("\n");
  const { frontmatter, frontmatterData, bodyStart } = extractFrontmatter(lines, {
    srcLine: (idx) => lineMap[idx] ?? idx + 1,
  });
  const findings: Finding[] = unterminated.map((line) => ({
    severity: "warning",
    component: "document",
    message: "unterminated HTML comment",
    line,
  }));
  const [nodes] = parseLines(lines, bodyStart, lineMap, undefined, undefined, findings);
  return { nodes, frontmatter, frontmatterData, files: [], findings };
}

// Parses an included file's prepared lines (see include.ts).
function parseIncludedBody(
  lines: string[],
  bodyStart: number,
  lineMap: number[],
  file: string,
  scope: IncludeScope,
): ASTNode[] {
  return parseLines(lines, bodyStart, lineMap, file, scope)[0];
}

function parseLines(
  lines: string[],
  startLine: number,
  lineMap: number[],
  file?: string,
  scope?: IncludeScope,
  sink: Finding[] | undefined = scope?.ctx.findings,
): [ASTNode[], number] {
  // Original 1-based source line of output line index `idx`.
  const srcLine = (idx: number) => lineMap[idx] ?? idx + 1;
  const sf = file ? { sourceFile: file } : {};
  // File path relative to the root document, as findings report it.
  const relFile = () =>
    file && scope ? path.relative(scope.ctx.rootDir, file).split(path.sep).join("/") : undefined;
  const nodes: ASTNode[] = [];
  let i = startLine;
  let textBuf: string[] = [];
  let textStartLine = srcLine(i);
  // Open fenced-code run: directive syntax inside fenced code stays literal text.
  let fence: string | null = null;
  let fenceLine = 0;

  const flushText = () => {
    const raw = textBuf.join("\n");
    const content = raw.trim();
    if (content) {
      // Leading blank lines are trimmed, so the node starts at its first non-blank line.
      const leadingBlank = raw.length - raw.trimStart().length;
      const skipped = raw.slice(0, leadingBlank).split("\n").length - 1;
      nodes.push({ type: "text", content, sourceLine: textStartLine + skipped, ...sf });
    }
    textBuf = [];
    textStartLine = srcLine(i);
  };

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const inFence = fence !== null;
    if (fence === null) {
      fence = FENCE_OPEN_RE.exec(line)?.[1] ?? null;
      if (fence !== null) fenceLine = srcLine(i);
    } else if (closesFence(line, fence)) {
      fence = null;
    }
    // Inside fenced code no line opens or closes a container or is a leaf directive,
    // so a `:::` in a code sample can neither end a hidden block nor start one.
    const containerOpen = inFence ? null : CONTAINER_OPEN_RE.exec(line);
    const isClose = !inFence && !containerOpen && CONTAINER_CLOSE_RE.test(line);

    if (isClose) {
      flushText();
      return [nodes, i]; // caller consumes the closing :::
    }

    if (containerOpen) {
      flushText();
      const name = containerOpen[1] ?? "";
      const params = parseDirectiveAttributes(containerOpen[2] ?? "");
      const sourceLine = srcLine(i);
      assertValidAudience(params, relFile(), sourceLine);
      i++;
      if (name === "raw") {
        const rawLines: string[] = [];
        while (i < lines.length && !CONTAINER_CLOSE_RE.test(lines[i] ?? "")) {
          rawLines.push(lines[i] ?? "");
          i++;
        }
        i++; // skip closing :::
        nodes.push({
          type: "component",
          block: {
            name,
            params,
            children: [],
            sourceLine,
            ...sf,
            form: "container",
            rawBody: rawLines.join("\n"),
          },
        });
        textStartLine = srcLine(i);
        continue;
      }
      const [children, closedAt] = parseLines(lines, i, lineMap, file, scope, sink);
      i = closedAt + 1; // skip the closing :::
      nodes.push({
        type: "component",
        block: { name, params, children, sourceLine, ...sf, form: "container" },
      });
      textStartLine = srcLine(i);
      continue;
    }

    let leaf = inFence ? null : LEAF_RE.exec(line);
    if (!leaf && !inFence && fence === null) {
      // A lone embed line between blank lines (or container edges) is an include.
      const target = embedTarget(line);
      const prev = i > startLine ? (lines[i - 1] ?? "") : "";
      const next = i + 1 < lines.length ? (lines[i + 1] ?? "") : "";
      if (
        target !== undefined &&
        (prev.trim() === "" || CONTAINER_OPEN_RE.test(prev)) &&
        (next.trim() === "" || CONTAINER_CLOSE_RE.test(next))
      ) {
        leaf = ["", "include", target, undefined] as unknown as RegExpExecArray;
      }
    }
    if (leaf) {
      flushText();
      const name = leaf[1] ?? "";
      const content = leaf[2];
      const params = parseDirectiveAttributes(leaf[3] ?? "");
      const sourceLine = srcLine(i);
      assertValidAudience(params, relFile(), sourceLine);
      if (name === "raw") {
        nodes.push({
          type: "component",
          block: {
            name,
            params,
            children: [],
            sourceLine,
            ...sf,
            form: "leaf",
            rawBody: content ?? "",
          },
        });
      } else if (name === "include") {
        const children = expandInclude(scope, file, sourceLine, content, params, parseIncludedBody);
        nodes.push({
          type: "component",
          block: { name, params, children, sourceLine, ...sf, form: "leaf" },
        });
      } else {
        const children: ASTNode[] = content ? [{ type: "text", content, sourceLine, ...sf }] : [];
        nodes.push({
          type: "component",
          block: { name, params, children, sourceLine, ...sf, form: "leaf" },
        });
      }
      i++;
      textStartLine = srcLine(i);
      continue;
    }

    textBuf.push(line);
    i++;
  }

  flushText();
  // A fence that runs to the end of the file swallows every directive after it as literal code.
  if (fence !== null) sink?.push(unclosedFenceFinding(fenceLine, relFile()));
  return [nodes, i];
}
