import path from "node:path";
import type Token from "markdown-it/lib/token.mjs";
import { markdown } from "../latex/md-to-latex.js";
import { attrLineContent, readTableAttrs } from "../latex/table-attrs.js";
import type { ASTNode, Finding, ParsedDocument, Visibility } from "../sdk/types.js";
import { loadGlossary, normalizeGlossaryText } from "./glossary.js";
import { type ComponentMap, isHidden, isTodoDirective, visibilityParams } from "./visibility.js";

/** Plain text of inline markdown: the text and inline-code runs, markup dropped. */
function plainText(tokens: Token[]): string {
  let out = "";
  for (const t of tokens) {
    if (t.type === "text" || t.type === "code_inline") out += t.content;
    else if (t.type === "softbreak" || t.type === "hardbreak") out += " ";
    if (t.children) out += plainText(t.children);
  }
  return out;
}

/** Headword for a term: `key` param when given, else the plain text of the raw content; normalised. */
export function glossaryKey(content: string, key?: string): string {
  if (key !== undefined) return normalizeGlossaryText(key);
  return normalizeGlossaryText(plainText(markdown.parseInline(content, {})));
}

export interface TermUse {
  key: string;
  /** Inside a heading, table header, table caption or link: the term is not linked. */
  plain: boolean;
  line: number;
  /** Relative posix path to the root directory. */
  file?: string;
}

type TextNode = Extract<ASTNode, { type: "text" }>;

export function collectTermUses(
  visibleDoc: ParsedDocument,
  visibility: Visibility,
  components?: ComponentMap,
): TermUse[] {
  const rootDir = visibleDoc.rootFile ? path.dirname(visibleDoc.rootFile) : undefined;
  const uses: TermUse[] = [];

  const visitText = (node: TextNode): void => {
    const file =
      rootDir !== undefined && node.sourceFile !== undefined
        ? path.relative(rootDir, node.sourceFile).split(path.sep).join("/")
        : undefined;

    const walk = (tokens: Token[], plain: boolean, line: number): void => {
      let links = 0;
      for (const t of tokens) {
        if (t.type === "link_open") links++;
        else if (t.type === "link_close") links = Math.max(0, links - 1);
        if (t.type !== "directive_inline") {
          // An image's alt children are never emitted, so they carry no uses.
          if (t.children && t.type !== "image") walk(t.children, plain || links > 0, line);
          continue;
        }
        const meta = (t.meta ?? {}) as {
          name?: string;
          params?: Record<string, string>;
          content?: string;
        };
        const name = meta.name ?? "";
        const params = meta.params ?? {};
        if (isHidden(visibilityParams(name, params, components), visibility)) continue;
        if (
          visibility.profile === "client" &&
          (isTodoDirective(name, components) || isTodoDirective(name, components, "todo-summary"))
        ) {
          continue;
        }
        // Mirrors the emitter: todo content is a plain context (it is filed in the .tdo list).
        const effective = plain || links > 0 || isTodoDirective(name, components);
        if (isTodoDirective(name, components, "term")) {
          uses.push({
            key: glossaryKey(meta.content ?? "", params.key),
            plain: effective,
            line,
            ...(file !== undefined ? { file } : {}),
          });
        }
        if (t.children) walk(t.children, effective, line);
      }
    };

    const tokens = markdown.parse(node.content, {});
    const skip = new Set<Token>();
    let inHead = false;
    let columns = 0;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i] as Token;
      if (t.type === "table_open") columns = 0;
      else if (t.type === "thead_open") inHead = true;
      else if (t.type === "thead_close") inHead = false;
      else if (t.type === "th_open" && inHead) columns++;
      else if (t.type === "table_close") {
        const para = tokens[i + 1];
        const inline = tokens[i + 2];
        if (para?.type === "paragraph_open" && inline) {
          const raw = attrLineContent(inline.content ?? "");
          if (raw !== undefined) {
            skip.add(inline);
            const caption = readTableAttrs(raw, columns).attrs.caption;
            if (caption !== undefined) {
              const at = node.sourceLine + (inline.map?.[0] ?? 0);
              walk(markdown.parseInline(caption, {}), true, at);
            }
          }
        }
      } else if (t.type === "inline" && t.children && !skip.has(t)) {
        const prev = tokens[i - 1]?.type;
        const plain = prev === "heading_open" || prev === "th_open";
        walk(t.children, plain, node.sourceLine + (t.map?.[0] ?? 0));
      }
    }
  };

  const visit = (nodes: ASTNode[]): void => {
    for (const node of nodes) {
      if (node.type === "text") visitText(node);
      else visit(node.block.children);
    }
  };
  visit(visibleDoc.nodes);
  return uses;
}

/** Number of `::glossary` blocks (aliases included), at any depth. */
export function countGlossaries(nodes: ASTNode[], components?: ComponentMap): number {
  let n = 0;
  for (const node of nodes) {
    if (node.type !== "component") continue;
    if (isTodoDirective(node.block.name, components, "glossary")) n++;
    n += countGlossaries(node.block.children, components);
  }
  return n;
}

export function glossaryFindings(
  visibleDoc: ParsedDocument,
  visibility: Visibility,
  components?: ComponentMap,
): Finding[] {
  const loaded = visibleDoc.rootFile
    ? loadGlossary(visibleDoc.frontmatterData ?? {}, path.dirname(visibleDoc.rootFile))
    : {
        configured: visibleDoc.frontmatterData?.glossary !== undefined,
        definitions: new Map(),
        findings: [] as Finding[],
      };
  const findings: Finding[] = [...loaded.findings];
  const uses = collectTermUses(visibleDoc, visibility, components);
  const at = (u: TermUse): Pick<Finding, "file" | "line"> => ({
    ...(u.file !== undefined ? { file: u.file } : {}),
    line: u.line,
  });

  for (const u of uses) {
    if (u.key === "") {
      findings.push({
        severity: "warning",
        component: "term",
        message: "term has an empty key",
        ...at(u),
      });
    }
  }
  const byKey = new Map<string, TermUse[]>();
  for (const u of uses) {
    if (u.key === "" || loaded.definitions.has(u.key)) continue;
    byKey.set(u.key, [...(byKey.get(u.key) ?? []), u]);
  }
  for (const [key, list] of byKey) {
    const first = list[0] as TermUse;
    findings.push({
      severity: "warning",
      component: "term",
      message: `term '${key}' has no glossary definition (${list.length === 1 ? "used once" : `used ${list.length} times`})`,
      ...at(first),
    });
  }

  const glossaries = countGlossaries(visibleDoc.nodes, components);
  const g = (message: string): Finding => ({ severity: "warning", component: "glossary", message });
  if (glossaries > 0) {
    if (!loaded.configured) {
      findings.push(g("::glossary is used but the frontmatter names no glossary files"));
    } else if (!uses.some((u) => loaded.definitions.has(u.key))) {
      findings.push(g("::glossary is used but no defined terms are used"));
    }
  }
  if (glossaries > 1)
    findings.push(g("::glossary is used more than once; terms link to the first"));
  return findings;
}
