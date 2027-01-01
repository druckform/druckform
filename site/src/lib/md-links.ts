import { relative, resolve, sep } from "node:path";

/** The folders of `docs/` that become pages on the site. */
export const publishedFolders = ["start", "write", "design", "kits", "extend", "reference"];

/** Glob for the published pages, relative to `docs/`. */
export const publishedPages = `{${publishedFolders.join(",")}}/**/*.md`;

const hasScheme = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

/**
 * Turns a link written in a docs file into the URL of the published page.
 * External links, `#anchor` links, absolute paths and links to files other than
 * Markdown pages stay as they are.
 */
export function toPageUrl(href: string, fromFile: string, docsDir: string): string {
  if (hasScheme.test(href) || href.startsWith("#") || href.startsWith("/")) return href;

  const hash = href.indexOf("#");
  const path = hash === -1 ? href : href.slice(0, hash);
  const anchor = hash === -1 ? "" : href.slice(hash);
  if (!path.endsWith(".md")) return href;

  const target = resolve(fromFile, "..", decodeURI(path));
  const parts = relative(resolve(docsDir), target).split(sep);
  if (parts[0] === ".." || !publishedFolders.includes(parts[0] ?? "") || parts.length < 2) {
    throw new Error(`${fromFile}: link to ${href} leaves the published docs`);
  }
  return `/docs/${parts.join("/").replace(/\.md$/, "")}/${anchor}`;
}
