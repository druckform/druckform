import { fileURLToPath } from "node:url";
import { unified } from "@astrojs/markdown-remark";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { rehypeMdLinks } from "./src/lib/rehype-md-links.ts";

const docsDir = fileURLToPath(new URL("../docs", import.meta.url));

export default defineConfig({
  site: "https://druckform.dev",
  trailingSlash: "always",
  prefetch: false, // Starlight turns it on, which adds a script to every page.
  redirects: { "/docs": "/docs/start/install/" },
  markdown: {
    processor: unified({ rehypePlugins: [[rehypeMdLinks, { docsDir }]] }),
  },
  integrations: [
    starlight({
      title: "druckform",
      sidebar: [
        {
          label: "Get started",
          items: [{ slug: "docs/start/install" }, { slug: "docs/start/first-document" }],
        },
      ],
    }),
  ],
});
