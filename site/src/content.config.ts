import { defineCollection } from "astro:content";
import { docsSchema } from "@astrojs/starlight/schema";
import { glob } from "astro/loaders";

export const collections = {
  docs: defineCollection({
    loader: glob({
      base: "../docs",
      pattern: "{start,write,design,kits,extend,reference}/**/*.md",
      generateId: ({ entry }) => `docs/${entry.replace(/\.md$/, "")}`,
    }),
    schema: docsSchema(),
  }),
};
