import { globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { publishedPages } from "../src/lib/md-links.ts";
import { sidebar } from "../src/lib/sidebar.ts";

const docsDir = fileURLToPath(new URL("../../docs", import.meta.url));

it("has every published page of the docs once", () => {
  const pages = globSync(publishedPages, { cwd: docsDir }).map(
    (page) => `docs/${page.replace(/\.md$/, "")}`,
  );
  const slugs = sidebar.flatMap(({ items }) => items.map(({ slug }) => slug));
  expect(slugs.sort()).toEqual(pages.sort());
});
