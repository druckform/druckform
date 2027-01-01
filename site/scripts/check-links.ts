import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const external = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? htmlFiles(join(dir, e.name))
      : e.name.endsWith(".html")
        ? [join(dir, e.name)]
        : [],
  );
}

const value = `"[^"]*"|'[^']*'|[^\\s>"']+`;
const startTag = new RegExp(
  `<[a-z][^\\s>/]*((?:[\\s/]+[^\\s=>/]+(?:=(?:${value}))?)+)[\\s/]*>`,
  "gi",
);
const attribute = new RegExp(`([^\\s=>/]+)(?:=(${value}))?`, "g");

/** The values of these attributes in all start tags. */
function attributes(html: string, names: string[]): string[] {
  const out: string[] = [];
  for (const [, tag = ""] of html.matchAll(startTag)) {
    for (const [, name = "", quoted = ""] of tag.matchAll(attribute)) {
      if (names.includes(name.toLowerCase())) out.push(quoted.replace(/^(["'])(.*)\1$/s, "$2"));
    }
  }
  return out;
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Finds the file that serves a URL path, or undefined. */
function fileFor(dist: string, urlPath: string): string | undefined {
  const base = join(dist, urlPath);
  const candidates = urlPath.endsWith("/")
    ? [join(base, "index.html")]
    : [base, join(base, "index.html"), `${base}.html`];
  return candidates.find((c) => existsSync(c) && statSync(c).isFile());
}

/**
 * Checks every internal `href` and `src` in the built pages: the target has to
 * exist, and an anchor has to match an `id` in the target page.
 * Returns one message per problem.
 */
export function checkLinks(distDir: string): string[] {
  const problems: string[] = [];
  const ids = new Map<string, Set<string>>();
  const idsOf = (file: string) => {
    let set = ids.get(file);
    if (!set) {
      set = new Set(attributes(readFileSync(file, "utf8"), ["id"]).map(decodeEntities));
      ids.set(file, set);
    }
    return set;
  };

  for (const page of htmlFiles(distDir)) {
    const pageUrl = `/${relative(distDir, page).split("\\").join("/")}`;
    const html = readFileSync(page, "utf8");
    for (const raw of attributes(html, ["href", "src"])) {
      const link = decodeEntities(raw).trim();
      if (link === "" || external.test(link)) continue;
      const hash = link.indexOf("#");
      const beforeHash = hash === -1 ? link : link.slice(0, hash);
      const anchor = hash === -1 ? "" : decode(link.slice(hash + 1));
      const pathPart = decode(beforeHash.split("?")[0] ?? "");

      let target: string | undefined = page;
      if (pathPart !== "") {
        const urlPath = pathPart.startsWith("/")
          ? pathPart
          : join(dirname(pageUrl), pathPart).split("\\").join("/") +
            (pathPart.endsWith("/") ? "/" : "");
        target = fileFor(distDir, urlPath);
      }
      if (!target) {
        problems.push(`${pageUrl}: no file for ${link}`);
        continue;
      }
      if (anchor !== "" && target.endsWith(".html") && !idsOf(target).has(anchor)) {
        problems.push(`${pageUrl}: no anchor for ${link}`);
      }
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2] ?? "dist";
  const problems = checkLinks(dist);
  for (const p of problems) console.error(p);
  if (problems.length > 0) {
    console.error(`${problems.length} broken link(s)`);
    process.exit(1);
  }
  console.log("links ok");
}
