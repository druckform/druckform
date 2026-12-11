import path from "node:path";
import type Token from "markdown-it/lib/token.mjs";
import type { ASTNode, Finding } from "../sdk/types.js";
import { markdown } from "./md-to-latex.js";

/** GitHub-style slug: lowercase, punctuation dropped, spaces become hyphens. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, "")
    .replace(/ /g, "-");
}

const EXPLICIT_ID = /\s*\{#([^\s{}]+)\}\s*$/;

/** Splits a trailing `{#id}` off a heading's inline tokens, mutating the last text token; returns the id or undefined. */
export function takeExplicitId(inline: Token): string | undefined {
  const last = inline.children?.[inline.children.length - 1];
  if (!last || last.type !== "text") return undefined;
  const m = EXPLICIT_ID.exec(last.content);
  if (!m) return undefined;
  last.content = last.content.slice(0, m.index);
  inline.content = inline.content.replace(EXPLICIT_ID, "");
  return m[1];
}

function plain(tokens: Token[] | null): string {
  let out = "";
  for (const t of tokens ?? []) {
    if (t.type === "directive_inline") continue;
    if (t.type === "softbreak" || t.type === "hardbreak") out += " ";
    else if (t.type === "text" || t.type === "code_inline") out += t.content;
    else if (t.children) out += plain(t.children);
  }
  return out;
}

/** Plain text of a heading's inline tokens; inline directives contribute nothing. */
export function headingText(inline: Token): string {
  return plain(inline.children).trim();
}

export type Resolution =
  | { ok: true; label: string }
  | { ok: false; reason: "file-not-included" | "file-hidden" | "no-heading" | "unknown-anchor" };

export interface HeadingIndex {
  /** Labels of the headings in this text node, in order (empty array when none). */
  labelsFor(node: ASTNode): string[];
  /** target: "#id", "id", "file.md", "file.md#id"; fromFile absolute or undefined (string input). */
  resolve(fromFile: string | undefined, target: string): Resolution;
  /** Duplicate explicit ids, as warnings with line (and absolute sourceFile in `file` — callers relativise). */
  findings: Finding[];
}

interface FileEntry {
  ids: Map<string, string>;
  first?: string;
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** A target without `#` is a file when it looks like a path, otherwise an anchor in the current file. */
function splitTarget(target: string): { file: string; anchor: string | undefined } {
  const hash = target.indexOf("#");
  if (hash >= 0) return { file: target.slice(0, hash), anchor: target.slice(hash + 1) };
  if (/\.md$/i.test(target) || target.includes("/")) return { file: target, anchor: undefined };
  return { file: "", anchor: target };
}

export function buildHeadingIndex(
  visibleNodes: ASTNode[],
  allFiles: string[],
  rootFile?: string,
): HeadingIndex {
  const labels = new Map<ASTNode, string[]>();
  const files = new Map<string, FileEntry>();
  const findings: Finding[] = [];
  let counter = 0;

  interface Occurrence {
    byFile: Map<string, { used: Set<string>; registers: boolean }>;
  }
  const occurrenceFor = (occ: Occurrence, file: string) => {
    let state = occ.byFile.get(file);
    if (!state) {
      state = { used: new Set(), registers: !files.has(file) };
      occ.byFile.set(file, state);
      if (state.registers) files.set(file, { ids: new Map() });
    }
    return state;
  };

  const walk = (nodes: ASTNode[], occ: Occurrence): void => {
    for (const node of nodes) {
      if (node.type === "component") {
        const { block } = node;
        walk(block.children, block.name === "include" ? { byFile: new Map() } : occ);
        continue;
      }
      const file = node.sourceFile ?? rootFile ?? "";
      const state = occurrenceFor(occ, file);
      const entry = files.get(file) as FileEntry;
      const nodeLabels: string[] = [];
      labels.set(node, nodeLabels);
      const tokens = markdown.parse(node.content, {});
      for (let i = 0; i < tokens.length; i++) {
        const open = tokens[i];
        const inline = tokens[i + 1];
        if (open?.type !== "heading_open" || inline?.type !== "inline") continue;
        const explicit = takeExplicitId(inline);
        const base = explicit ?? slugify(headingText(inline));
        let id: string | undefined = base;
        if (state.used.has(base)) {
          if (explicit !== undefined) {
            // A repeated explicit id is not a target; the heading still gets a label.
            findings.push({
              severity: "warning",
              component: "heading",
              message: `duplicate heading id '${explicit}'`,
              line: node.sourceLine + (inline.map?.[0] ?? 0),
              ...(node.sourceFile !== undefined && { file: node.sourceFile }),
            });
            id = undefined;
          } else {
            let n = 1;
            while (state.used.has(`${base}-${n}`)) n++;
            id = `${base}-${n}`;
          }
        }
        const label = `sec:${++counter}`;
        nodeLabels.push(label);
        if (id !== undefined) state.used.add(id);
        if (state.registers) {
          entry.first ??= label;
          if (id !== undefined) entry.ids.set(id, label);
        }
      }
    }
  };
  walk(visibleNodes, { byFile: new Map() });

  return {
    labelsFor: (node) => labels.get(node) ?? [],
    findings,
    resolve(fromFile, target) {
      const { file: rawFile, anchor: rawAnchor } = splitTarget(target);
      const from = fromFile ?? "";
      const filePart = decode(rawFile);
      const abs = filePart === "" ? from : path.resolve(path.dirname(from), filePart);
      const entry = files.get(abs);
      if (!entry) {
        return { ok: false, reason: allFiles.includes(abs) ? "file-hidden" : "file-not-included" };
      }
      if (rawAnchor === undefined || rawAnchor === "") {
        return entry.first ? { ok: true, label: entry.first } : { ok: false, reason: "no-heading" };
      }
      const anchor = decode(rawAnchor);
      // Obsidian-style heading links carry the heading text; exact ids win.
      const label = entry.ids.get(anchor) ?? entry.ids.get(slugify(anchor));
      return label ? { ok: true, label } : { ok: false, reason: "unknown-anchor" };
    },
  };
}
