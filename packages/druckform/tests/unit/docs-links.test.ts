import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The READMEs and the skills are read on GitHub and npm, where no build checks their links.
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const ON_GITHUB = "https://github.com/druckform/druckform/blob/main/";
const FILES = [
  "README.md",
  "packages/druckform/README.md",
  "claude-plugin/skills/druckform/SKILL.md",
  "claude-plugin/skills/druckform-authoring/SKILL.md",
];

interface DocsLink {
  target: string;
  file: string;
  anchor: string | undefined;
}

/** The links of a file to `docs/`: relative Markdown links and URLs of the main branch on GitHub. */
function docsLinks(markdown: string, from: string): DocsLink[] {
  const relative = [...markdown.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1] as string)
    .filter((target) => !/^(?:[a-z]+:|#)/i.test(target))
    .map((target) => ({ target, at: path.posix.join(path.posix.dirname(from), target) }));
  const urls = [...markdown.matchAll(/https:\/\/github\.com\/druckform\/druckform\/[^\s)>`,]+/g)]
    .map((m) => m[0].replace(/[.;:]+$/, ""))
    .filter((target) => target.startsWith(ON_GITHUB))
    .map((target) => ({ target, at: target.slice(ON_GITHUB.length) }));
  return [...relative, ...urls]
    .filter(({ at }) => at.startsWith("docs/"))
    .map(({ target, at }) => {
      const [file = "", anchor] = at.split("#");
      return { target, file, anchor };
    });
}

/** The anchors GitHub gives the headings of a file. Headings inside code fences don't count. */
function anchors(markdown: string): Set<string> {
  const found = new Set<string>();
  const seen = new Map<string, number>();
  let fence: string | undefined;
  for (const line of markdown.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (mark) {
      const [, ticks = "", rest = ""] = mark;
      if (fence === undefined) fence = ticks;
      else if (ticks.startsWith(fence) && rest.trim() === "") fence = undefined;
      continue;
    }
    const heading = fence === undefined ? /^#{1,6}\s+(.+?)\s*#*$/.exec(line) : null;
    if (!heading) continue;
    const slug = (heading[1] as string)
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
      .replace(/ /g, "-");
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    found.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return found;
}

describe("links to the documentation", () => {
  it.each(FILES)("%s links only to pages and headings that exist", (from) => {
    const links = docsLinks(fs.readFileSync(path.join(ROOT, from), "utf8"), from);
    expect(links.length).toBeGreaterThan(0);
    const broken = links.filter(({ file, anchor }) => {
      const full = path.join(ROOT, file);
      if (!fs.existsSync(full)) return true;
      return anchor !== undefined && !anchors(fs.readFileSync(full, "utf8")).has(anchor);
    });
    expect(broken.map((l) => l.target)).toEqual([]);
  });

  it("follows GitHub's rules for anchors", () => {
    const page = "# A & B\n## `druck kit add`\n```md\n# Not me\n```\n## Size\n## Size\n";
    expect([...anchors(page)]).toEqual(["a--b", "druck-kit-add", "size", "size-1"]);
  });
});
