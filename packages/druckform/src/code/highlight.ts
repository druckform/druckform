import { escapeTeX } from "../sdk/tex.js";
import { lowlightInstance } from "./languages.js";

export type CodeGroup =
  | "Keyword"
  | "String"
  | "Comment"
  | "Number"
  | "Function"
  | "Type"
  | "Meta"
  | "Variable"
  | "Added"
  | "Removed";

/**
 * highlight.js scope → colour group. A scope is the first class without `hljs-`, then its
 * sub-scopes (`title.function`); the full name is tried before the first part. Scopes not
 * listed print in the text colour.
 */
export const SCOPE_GROUPS: Record<string, CodeGroup> = {
  keyword: "Keyword",
  literal: "Keyword",
  "variable.language": "Keyword",
  "selector-tag": "Keyword",
  name: "Keyword",
  built_in: "Type",
  type: "Type",
  "title.class": "Type",
  "title.class.inherited": "Type",
  number: "Number",
  string: "String",
  regexp: "String",
  symbol: "String",
  char: "String",
  link: "String",
  code: "String",
  comment: "Comment",
  doctag: "Comment",
  quote: "Comment",
  title: "Function",
  "title.function": "Function",
  "title.function.invoke": "Function",
  "selector-class": "Function",
  "selector-id": "Function",
  "selector-attr": "Function",
  "selector-pseudo": "Function",
  meta: "Meta",
  attr: "Meta",
  section: "Meta",
  bullet: "Meta",
  variable: "Variable",
  "template-variable": "Variable",
  attribute: "Variable",
  property: "Variable",
  params: "Variable",
  subst: "Variable",
  addition: "Added",
  deletion: "Removed",
};

interface Segment {
  text: string;
  group?: CodeGroup;
}

interface HastNode {
  type: string;
  value?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
}

function scopeGroup(classes: string[]): CodeGroup | undefined {
  const [first, ...rest] = classes;
  if (!first?.startsWith("hljs-")) return undefined;
  const head = first.slice(5);
  const full = [head, ...rest.map((c) => c.replace(/_+$/, ""))].join(".");
  return SCOPE_GROUPS[full] ?? SCOPE_GROUPS[head];
}

function segments(code: string, lang: string | undefined): Segment[] {
  if (lang === undefined || lang === "plain") return [{ text: code }];
  const tree = lowlightInstance().highlight(lang, code) as unknown as HastNode;
  const out: Segment[] = [];
  const walk = (nodes: HastNode[], group: CodeGroup | undefined) => {
    for (const node of nodes) {
      if (node.type === "text") {
        out.push(group ? { text: node.value ?? "", group } : { text: node.value ?? "" });
      } else if (node.children) {
        walk(node.children, scopeGroup(node.properties?.className ?? []) ?? group);
      }
    }
  };
  walk(tree.children ?? [], undefined);
  return out;
}

/** `\`, `{`, `}` as macros: everything else is literal inside fvextra's Verbatim. */
const escapeVerbatim = (s: string): string =>
  s.replace(/[\\{}]/g, (c) =>
    c === "\\" ? "\\druckCodeBS{}" : c === "{" ? "\\druckCodeLB{}" : "\\druckCodeRB{}",
  );

const wrap = (text: string, group: CodeGroup | undefined): string =>
  group && text !== "" ? `\\druckCode{${group}}{${text}}` : text;

/**
 * Body for `Verbatim` with `commandchars=\\\{\}`: tokens as `\druckCode{<Group>}{…}`, closed
 * at every line end so fvextra sees whole lines. `lang` is a highlight.js key, `"plain"` or
 * undefined (plain).
 */
export function highlightBlock(code: string, lang: string | undefined): string {
  const lines: string[] = [""];
  for (const seg of segments(code, lang)) {
    seg.text.split("\n").forEach((part, i) => {
      if (i > 0) lines.push("");
      lines[lines.length - 1] += wrap(escapeVerbatim(part), seg.group);
    });
  }
  return lines.join("\n");
}

/** Inline code for running text: the same token macros, text escaped with escapeTeX. */
export function highlightInline(code: string, lang: string | undefined): string {
  return segments(code, lang)
    .map((seg) => wrap(escapeTeX(seg.text), seg.group))
    .join("");
}

const ESCAPED = "(?:[^{}]|\\\\druckCode(?:BS|LB|RB)\\{\\})*";
const TOKEN_RE = new RegExp(`\\\\druckCode\\{[A-Za-z]+\\}\\{(${ESCAPED})\\}`, "g");

/** The source back from `highlightBlock` output (the inverse, for checks and tests). */
export function stripCodeMarkup(latex: string): string {
  return latex
    .replace(TOKEN_RE, "$1")
    .replace(/\\druckCode(BS|LB|RB)\{\}/g, (_, m: string) =>
      m === "BS" ? "\\" : m === "LB" ? "{" : "}",
    );
}
