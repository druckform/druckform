import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import type { ASTNode, ParsedDocument } from "../sdk/types.js";
import { stripHtmlComments } from "./comments.js";
import { parseDirectiveAttributes } from "./directive-attrs.js";

// Container: three colons, tight name, optional {attrs}. Closed by a `:::` line.
const CONTAINER_OPEN_RE = /^:::([A-Za-z][\w-]*)\s*(?:\{([^}]*)\})?\s*$/;
const CONTAINER_CLOSE_RE = /^:::\s*$/;
// Leaf: two colons, tight name, optional [content], optional {attrs}, own line.
const LEAF_RE = /^::([A-Za-z][\w-]*)(?:\[([^\]]*)\])?\s*(?:\{([^}]*)\})?\s*$/;

// Detects a leading `---` … `---` YAML frontmatter block. Only a `---` on the
// very first line with a later closing `---` counts; otherwise the leading `---`
// is ordinary content (e.g. a GFM horizontal rule). Body source-line numbers are
// preserved because the body is parsed from `bodyStart` against the same array.
function extractFrontmatter(lines: string[]): {
  frontmatter: Record<string, string>;
  bodyStart: number;
} {
  if (lines[0]?.trim() !== "---") return { frontmatter: {}, bodyStart: 0 };
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]?.trim() === "---") {
      close = i;
      break;
    }
  }
  if (close < 0) return { frontmatter: {}, bodyStart: 0 };
  const parsed = (yaml.load(lines.slice(1, close).join("\n")) ?? {}) as Record<string, unknown>;
  const frontmatter: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (v !== null && typeof v !== "object") frontmatter[k] = String(v);
  }
  return { frontmatter, bodyStart: close + 1 };
}

export function parseDocument(filePath: string): ParsedDocument {
  const rootFile = path.resolve(filePath);
  const doc = parseContent(fs.readFileSync(rootFile, "utf8"), rootFile);
  return { ...doc, rootFile, files: [rootFile] };
}

export function parseMarkdownString(content: string): ParsedDocument {
  return parseContent(content);
}

function parseContent(content: string, file?: string): ParsedDocument {
  const { text, lineMap } = stripHtmlComments(content);
  const lines = text.split("\n");
  const { frontmatter, bodyStart } = extractFrontmatter(lines);
  const [nodes] = parseLines(lines, bodyStart, lineMap, file);
  return { nodes, frontmatter, files: [], findings: [] };
}

function parseLines(
  lines: string[],
  startLine: number,
  lineMap: number[],
  file?: string,
): [ASTNode[], number] {
  // Original 1-based source line of output line index `idx`.
  const srcLine = (idx: number) => lineMap[idx] ?? idx + 1;
  const sf = file ? { sourceFile: file } : {};
  const nodes: ASTNode[] = [];
  let i = startLine;
  let textBuf: string[] = [];
  let textStartLine = srcLine(i);

  const flushText = () => {
    const content = textBuf.join("\n").trim();
    if (content) {
      nodes.push({ type: "text", content, sourceLine: textStartLine, ...sf });
    }
    textBuf = [];
    textStartLine = srcLine(i);
  };

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const containerOpen = CONTAINER_OPEN_RE.exec(line);
    const isClose = CONTAINER_CLOSE_RE.test(line) && !containerOpen;

    if (isClose) {
      flushText();
      return [nodes, i]; // caller consumes the closing :::
    }

    if (containerOpen) {
      flushText();
      const name = containerOpen[1] ?? "";
      const params = parseDirectiveAttributes(containerOpen[2] ?? "");
      const sourceLine = srcLine(i);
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
      const [children, closedAt] = parseLines(lines, i, lineMap, file);
      i = closedAt + 1; // skip the closing :::
      nodes.push({
        type: "component",
        block: { name, params, children, sourceLine, ...sf, form: "container" },
      });
      textStartLine = srcLine(i);
      continue;
    }

    const leaf = LEAF_RE.exec(line);
    if (leaf) {
      flushText();
      const name = leaf[1] ?? "";
      const content = leaf[2];
      const params = parseDirectiveAttributes(leaf[3] ?? "");
      const sourceLine = srcLine(i);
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
  return [nodes, i];
}
