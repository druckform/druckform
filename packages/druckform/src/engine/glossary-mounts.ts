import fs from "node:fs";
import path from "node:path";
import { extractFrontmatter } from "../parse/frontmatter.js";

/** Absolute paths of the glossary files named in the document's frontmatter; [] when unreadable or absent. Never throws. */
export function glossaryFiles(inPath: string, cwd: string): string[] {
  try {
    const abs = path.resolve(cwd, inPath);
    const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
    const g = extractFrontmatter(lines).frontmatterData.glossary;
    if (g === undefined) return [];
    const list = typeof g === "string" ? [g] : g;
    if (!Array.isArray(list) || !list.every((x) => typeof x === "string")) return [];
    return list.map((f) => path.resolve(path.dirname(abs), f as string));
  } catch {
    return [];
  }
}
