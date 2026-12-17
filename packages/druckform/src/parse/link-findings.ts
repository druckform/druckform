import path from "node:path";
import { buildHeadingIndex } from "../latex/heading-index.js";
import { classifyLink, textAttr } from "../latex/tokens-to-latex.js";
import type { ASTNode, Finding, ParsedDocument, Profile } from "../sdk/types.js";
import { walkInline } from "./inline-walk.js";
import { type ComponentMap, isTodoDirective } from "./visibility.js";

const toPosix = (p: string): string => p.split(path.sep).join("/");

/** The target's file as a path relative to the root directory (the file itself for a bare anchor). */
function targetFile(from: string | undefined, target: string, rootDir: string): string {
  const raw = target.split("#")[0] ?? "";
  let file = raw;
  try {
    file = decodeURIComponent(raw);
  } catch {
    // keep as written
  }
  if (file === "" || !from) return file || toPosix(from ? path.relative(rootDir, from) : "");
  return toPosix(path.relative(rootDir, path.resolve(path.dirname(from), file)));
}

/**
 * Warnings for broken links, unresolved section references and duplicate heading ids.
 * `visibleDoc` has its nodes already filtered for the profile, so hidden content is
 * never checked and a link into hidden content reports as hidden.
 */
export function linkFindings(
  visibleDoc: ParsedDocument,
  profile: Profile,
  components?: ComponentMap,
): Finding[] {
  const rootDir = visibleDoc.rootFile ? path.dirname(visibleDoc.rootFile) : undefined;
  const index = buildHeadingIndex(visibleDoc.nodes, visibleDoc.files, visibleDoc.rootFile);
  const findings: Finding[] = index.findings.map((f) => ({
    ...f,
    ...(f.file !== undefined &&
      rootDir !== undefined && { file: toPosix(path.relative(rootDir, f.file)) }),
  }));

  const report = (
    node: Extract<ASTNode, { type: "text" }>,
    target: string,
    component: "link" | "ref",
    at: { file?: string; line: number },
  ): void => {
    const res = index.resolve(node.sourceFile ?? visibleDoc.rootFile, target);
    if (res.ok) return;
    const file = () => targetFile(node.sourceFile ?? visibleDoc.rootFile, target, rootDir ?? "");
    let message: string;
    if (component === "ref") message = `unresolved section reference: ${target}`;
    else if (res.reason === "file-not-included") message = `link to file not included: ${target}`;
    else if (res.reason === "unknown-anchor") message = `unknown anchor: ${target}`;
    else if (res.reason === "file-hidden")
      message = `link target ${file()} is hidden in profile ${profile}`;
    else message = `no heading to link to in ${file()}`;
    findings.push({ severity: "warning", component, message, ...at });
  };

  const walkNodes = (nodes: ASTNode[]): void => {
    for (const node of nodes) {
      if (node.type === "component") {
        walkNodes(node.block.children);
        continue;
      }
      walkInline(
        node,
        (token, at) => {
          if (token.type === "link_open") {
            const href = textAttr(token, "href");
            if (classifyLink(href) === "internal") report(node, href, "link", at(rootDir));
            return true;
          }
          const meta = token.meta as {
            name: string;
            params: Record<string, string>;
            content?: string;
          };
          if (isTodoDirective(meta.name, components, "ref")) {
            const entry = components?.[meta.name];
            const kind = { ...entry?.defaults, ...meta.params }.kind;
            if (kind === "section") report(node, meta.content ?? "", "ref", at(rootDir));
          }
          return true;
        },
        ["directive_inline", "link_open"],
      );
    }
  };
  walkNodes(visibleDoc.nodes);
  return findings;
}
