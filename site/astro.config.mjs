import { fileURLToPath } from "node:url";
import { unified } from "@astrojs/markdown-remark";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { codeTheme } from "./src/lib/code-theme.ts";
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
      disable404Route: true, // src/pages/404.astro
      customCss: ["./src/styles/brand.css", "./src/styles/docs.css"],
      components: {
        Header: "./src/components/docs/Header.astro",
        Footer: "./src/components/docs/Footer.astro",
        MobileMenuFooter: "./src/components/docs/MobileMenuFooter.astro",
        ThemeProvider: "./src/components/docs/ThemeProvider.astro",
      },
      head: [
        {
          tag: "meta",
          attrs: { property: "og:image", content: "https://druckform.dev/preview.png" },
        },
      ],
      expressiveCode: {
        themes: [codeTheme],
        defaultProps: { frame: "none" },
        styleOverrides: {
          borderWidth: "0px",
          codeFontFamily: "var(--font-code)",
          codeFontSize: "0.875rem",
          codeLineHeight: "1.7",
          codePaddingBlock: "1rem",
          codePaddingInline: "1.25rem",
          uiFontFamily: "var(--font-text)",
          frames: { frameBoxShadowCssValue: "none" },
        },
      },
      sidebar: [
        {
          label: "Get started",
          items: [{ slug: "docs/start/install" }, { slug: "docs/start/first-document" }],
        },
      ],
    }),
  ],
});
