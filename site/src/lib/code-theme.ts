/** Colours of code blocks: the brand's, and a light pink instead of magenta for contrast. */
export const codeTheme = {
  name: "druckform",
  type: "dark" as const,
  colors: { "editor.background": "#3a3738", "editor.foreground": "#ffffff" },
  tokenColors: [
    {
      scope: ["comment", "punctuation.definition", "meta.separator", "fenced_code.block.language"],
      settings: { foreground: "#bdb9ba" },
    },
    {
      scope: ["keyword", "storage", "entity.name.tag", "support.type.property-name", "variable"],
      settings: { foreground: "#ff9fd0" },
    },
    {
      scope: ["string", "constant", "markup.inline.raw"],
      settings: { foreground: "#ffdd00" },
    },
    {
      scope: ["heading", "markup.heading", "entity.name.section", "markup.bold"],
      settings: { foreground: "#ffffff", fontStyle: "bold" },
    },
  ],
};
