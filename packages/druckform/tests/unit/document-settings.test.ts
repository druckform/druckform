import { describe, expect, it } from "vitest";
import { ENGINE_CORE } from "../../src/latex/composer.js";
import {
  LANGS,
  documentSettings,
  engineCore,
  numberingPreamble,
} from "../../src/latex/document-settings.js";

describe("documentSettings", () => {
  it("defaults to global numbering without babel", () => {
    expect(documentSettings({})).toEqual({
      sectionNumbering: false,
      numberFormat: "point",
      errors: [],
    });
  });

  it("maps every supported lang to its babel option", () => {
    expect(LANGS).toEqual({
      en: "english",
      de: "ngerman",
      fr: "french",
      es: "spanish,es-tabla",
      it: "italian",
      nl: "dutch",
    });
    for (const [code, option] of Object.entries(LANGS)) {
      expect(documentSettings({ lang: code }).babel).toBe(option);
    }
    expect(documentSettings({ lang: "de" }).babel).toBe("ngerman");
  });

  it("rejects an unknown lang", () => {
    const s = documentSettings({ lang: "xx" });
    expect(s.errors).toEqual(["unknown lang 'xx' (supported: en, de, fr, es, it, nl)"]);
    expect(s.babel).toBeUndefined();
  });

  it("parses figure-numbering", () => {
    expect(documentSettings({ "figure-numbering": "section" }).sectionNumbering).toBe(true);
    expect(documentSettings({ "figure-numbering": "global" }).sectionNumbering).toBe(false);
    expect(documentSettings({ "figure-numbering": "chapter" }).errors).toEqual([
      "figure-numbering must be 'global' or 'section'",
    ]);
  });
});

describe("engineCore / numberingPreamble", () => {
  it("equals ENGINE_CORE without babel", () => {
    expect(engineCore()).toBe(ENGINE_CORE);
  });

  it("inserts babel between fontspec and hyperref", () => {
    const lines = engineCore("ngerman").split("\n");
    const i = lines.indexOf("\\usepackage{fontspec}");
    expect(lines[i + 1]).toBe("\\usepackage[shorthands=off,ngerman]{babel}");
    expect(lines.indexOf("\\usepackage{hyperref}")).toBeGreaterThan(i + 1);
  });

  it("emits counterwithin only for section numbering", () => {
    expect(numberingPreamble(false)).toBe("");
    expect(numberingPreamble(true)).toBe(
      "\\counterwithin{figure}{section}\n\\counterwithin{table}{section}",
    );
  });
});

describe("numberformat", () => {
  it("defaults from lang", () => {
    expect(documentSettings({ lang: "de" }).numberFormat).toBe("comma");
    expect(documentSettings({ lang: "en" }).numberFormat).toBe("point");
    expect(documentSettings({}).numberFormat).toBe("point");
  });

  it("frontmatter overrides lang", () => {
    expect(documentSettings({ lang: "de", numberformat: "point" }).numberFormat).toBe("point");
    expect(documentSettings({ numberformat: "comma" }).numberFormat).toBe("comma");
  });

  it("rejects other values", () => {
    expect(documentSettings({ numberformat: "x" }).errors).toContain(
      "numberformat must be 'comma' or 'point'",
    );
  });
});
