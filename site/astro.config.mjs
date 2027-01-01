import { fileURLToPath } from "node:url";
import { unified } from "@astrojs/markdown-remark";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { codeLabels } from "./src/lib/code-labels.ts";
import { codeTheme } from "./src/lib/code-theme.ts";
import { rehypeMdLinks } from "./src/lib/rehype-md-links.ts";

const copyIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none" stroke="black" stroke-width="1.75"><path d="M7 7V3h10v10h-4M3 7h10v10H3z"/></svg>`;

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
      customCss: ["./src/styles/brand.css", "./src/styles/code.css", "./src/styles/docs.css"],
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
        { tag: "script", content: codeLabels },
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
          frames: {
            frameBoxShadowCssValue: "none",
            // The copy button looks like the one in Command.astro.
            copyIcon: `url("data:image/svg+xml,${encodeURIComponent(copyIcon)}")`,
            inlineButtonForeground: "#bdb9ba",
            inlineButtonBackgroundHoverOrFocusOpacity: "0",
            inlineButtonBackgroundActiveOpacity: "0",
            inlineButtonBorderOpacity: "0",
            tooltipSuccessBackground: "#231f20",
            tooltipSuccessForeground: "#ffffff",
          },
        },
      },
      sidebar: [
        {
          label: "Get started",
          items: [
            { slug: "docs/start/install" },
            { slug: "docs/start/first-document" },
            { slug: "docs/start/claude-code" },
          ],
        },
        {
          label: "Write",
          items: [
            { slug: "docs/write/text" },
            { slug: "docs/write/tables" },
            { slug: "docs/write/figures" },
            { slug: "docs/write/diagrams" },
            { slug: "docs/write/charts" },
            { slug: "docs/write/code" },
            { slug: "docs/write/components" },
            { slug: "docs/write/glossary" },
            { slug: "docs/write/several-files" },
            { slug: "docs/write/profiles" },
            { slug: "docs/write/language-and-metadata" },
          ],
        },
        {
          label: "Design",
          items: [
            { slug: "docs/design/styles" },
            { slug: "docs/design/templates" },
            { slug: "docs/design/page-layout" },
            { slug: "docs/design/projects" },
          ],
        },
        {
          label: "Kits",
          items: [
            { slug: "docs/kits/use" },
            { slug: "docs/kits/consulting" },
            { slug: "docs/kits/create" },
            { slug: "docs/kits/company-plugins" },
          ],
        },
        {
          label: "Extend",
          items: [
            { slug: "docs/extend/first-component" },
            { slug: "docs/extend/component-code" },
            { slug: "docs/extend/override" },
            { slug: "docs/extend/permissions" },
          ],
        },
        {
          label: "Reference",
          items: [
            { slug: "docs/reference/commands" },
            { slug: "docs/reference/components" },
            { slug: "docs/reference/style" },
            { slug: "docs/reference/docker" },
            { slug: "docs/reference/environment" },
            { slug: "docs/reference/errors" },
          ],
        },
      ],
    }),
  ],
});
