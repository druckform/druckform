import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { publishedPages } from "../src/lib/md-links.ts";

const docsDir = fileURLToPath(new URL("../../docs", import.meta.url));

const unwanted = /\b(no\s+longer|as\s+before|is\s+gone|previously|formerly)\b|[\u2013\u2014]/gi;
const fencedCode = /^ *(`{3,})[\s\S]*?^ *\1`*$/gm;
const inlineCode = /(`+).+?\1/g;
const blank = (code: string) => code.replace(/[^\n]/g, " ");

/** History and long dashes outside of code, each as `file:line: text`. */
function findings(text: string, file: string): string[] {
  const prose = text.replace(fencedCode, blank).replace(inlineCode, blank);
  return [...prose.matchAll(unwanted)].map((match) => {
    const line = prose.slice(0, match.index).split("\n").length;
    return `${file}:${line}: ${match[0]}`;
  });
}

it("finds history and long dashes, but not in code", () => {
  const page = [
    "---",
    "title: Files as before",
    "---",
    "`a \u2014 b` and ``no ` longer`` no",
    "longer \u2013 x",
    "````markdown",
    "```text",
    "is gone",
    "```",
    "previously",
    "````",
    "Formerly",
  ].join("\n");
  expect(findings(page, "a.md")).toEqual([
    "a.md:2: as before",
    "a.md:4: no\nlonger",
    "a.md:5: \u2013",
    "a.md:12: Formerly",
  ]);
});

it("published pages describe druckform as it is today, without long dashes", () => {
  const pages = globSync(publishedPages, { cwd: docsDir });
  expect(pages).toContain("write/text.md");
  expect(
    pages.flatMap((page) => findings(readFileSync(join(docsDir, page), "utf8"), `docs/${page}`)),
  ).toEqual([]);
});
