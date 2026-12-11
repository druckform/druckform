import { describe, expect, it } from "vitest";
import type { StyleConfig } from "../../src/sdk/types.js";
import { colorName, compileStyle, tokenMacro } from "../../src/style/compiler.js";

const minimalConfig: StyleConfig = {
  $schema: "style-v1",
  tokens: {
    colors: { accent: "#2E5AAC", warning: "#B26A00" },
    fonts: { main: "TeX Gyre Pagella", mono: "JetBrains Mono" },
    spacing: { blockGap: "0.8em" },
  },
};

describe("compileStyle", () => {
  it("emits \\definecolor for each color token", () => {
    const preamble = compileStyle(minimalConfig);
    expect(preamble).toContain("\\definecolor{druckAccent}{HTML}{2E5AAC}");
    expect(preamble).toContain("\\definecolor{druckWarning}{HTML}{B26A00}");
  });

  it("emits \\setmainfont and \\setmonofont", () => {
    const preamble = compileStyle(minimalConfig);
    expect(preamble).toContain("\\setmainfont{TeX Gyre Pagella}");
    expect(preamble).toContain("\\setmonofont{JetBrains Mono}");
  });

  it("emits \\newlength + \\setlength for spacing tokens", () => {
    const preamble = compileStyle(minimalConfig);
    expect(preamble).toContain("\\newlength{\\druckBlockGap}");
    expect(preamble).toContain("\\setlength{\\druckBlockGap}{0.8em}");
  });

  it("handles empty tokens gracefully", () => {
    const config: StyleConfig = { $schema: "style-v1", tokens: {} };
    expect(() => compileStyle(config)).not.toThrow();
  });
});

describe("tokenMacro", () => {
  it("returns the LaTeX macro name for a token", () => {
    expect(tokenMacro("accent")).toBe("\\druckAccent");
    expect(tokenMacro("blockGap")).toBe("\\druckBlockGap");
  });
});

describe("compileStyle fonts", () => {
  it("emits a bare \\setmainfont for the string form", () => {
    const cfg: StyleConfig = { $schema: "style-v1", tokens: { fonts: { main: "Noto Sans" } } };
    const out = compileStyle(cfg);
    expect(out).toContain("\\setmainfont{Noto Sans}");
    expect(out).not.toContain("\\setmainfont{Noto Sans}[");
  });

  it("emits fontspec options for the object form", () => {
    const cfg: StyleConfig = {
      $schema: "style-v1",
      tokens: { fonts: { main: { name: "Noto Sans", options: "AutoFakeBold=2.2" } } },
    };
    const out = compileStyle(cfg);
    expect(out).toContain("\\setmainfont{Noto Sans}[AutoFakeBold=2.2]");
  });

  it("supports the object form for mono too", () => {
    const cfg: StyleConfig = {
      $schema: "style-v1",
      tokens: { fonts: { mono: { name: "JetBrains Mono", options: "Scale=0.9" } } },
    };
    const out = compileStyle(cfg);
    expect(out).toContain("\\setmonofont{JetBrains Mono}[Scale=0.9]");
  });
});

describe("page geometry", () => {
  it("defaults to a4 when no page tokens are given", () => {
    const out = compileStyle({ $schema: "style-v1", tokens: {} });
    expect(out).toContain("\\geometry{a4paper}");
  });

  it("maps letter to letterpaper", () => {
    const out = compileStyle({
      $schema: "style-v1",
      tokens: { page: { size: "letter" } },
    });
    expect(out).toContain("\\geometry{letterpaper}");
  });

  it("appends a uniform margin", () => {
    const out = compileStyle({
      $schema: "style-v1",
      tokens: { page: { size: "a4", margin: "2.5cm" } },
    });
    expect(out).toContain("\\geometry{a4paper,margin=2.5cm}");
  });

  it("puts per-side margins after the uniform margin so they win", () => {
    const out = compileStyle({
      $schema: "style-v1",
      tokens: { page: { margin: "2cm", top: "4cm" } },
    });
    // geometry applies options left to right; top= must follow margin=.
    expect(out).toContain("\\geometry{a4paper,margin=2cm,top=4cm}");
  });

  it("never emits \\usepackage[...]{geometry} — the core loads it bare", () => {
    const out = compileStyle({ $schema: "style-v1", tokens: { page: { size: "a4" } } });
    expect(out).not.toMatch(/usepackage\[[^\]]*\]\{geometry\}/);
  });
});

describe("colorName", () => {
  it("returns the bare xcolor name of a colour token", () => {
    expect(colorName("calloutBg", { calloutBg: "#fff" })).toBe("druckCalloutBg");
  });

  it("throws for a name that is not a colour token", () => {
    expect(() => colorName("nope", { accent: "#000" })).toThrow(
      /Unknown colour token 'nope'; defined colours: accent/,
    );
  });

  it("throws for a non-colour token such as a spacing name", () => {
    expect(() => colorName("blockgap", {})).toThrow(/Unknown colour token 'blockgap'/);
  });
});
