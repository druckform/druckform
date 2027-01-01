import type { Element, Root } from "hast";
import { visit } from "unist-util-visit";
import { toPageUrl } from "./md-links.ts";

/** Rewrites links between docs files (`other.md#part`) to page URLs. */
export function rehypeMdLinks(options: { docsDir: string }) {
  return (tree: Root, file: { path?: string }) => {
    const from = file.path;
    if (!from) return;
    visit(tree, "element", (node: Element) => {
      const href = node.properties?.href;
      if (node.tagName === "a" && typeof href === "string") {
        node.properties.href = toPageUrl(href, from, options.docsDir);
      }
    });
  };
}
