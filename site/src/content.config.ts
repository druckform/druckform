import { defineCollection } from "astro:content";
import { docsSchema } from "@astrojs/starlight/schema";
import { glob } from "astro/loaders";
import { publishedPages } from "./lib/md-links.ts";

export const collections = {
  docs: defineCollection({
    loader: glob({
      base: "../docs",
      pattern: publishedPages,
      generateId: ({ entry }) => `docs/${entry.replace(/\.md$/, "")}`,
    }),
    schema: docsSchema(),
  }),
};
