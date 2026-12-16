import { describe, expect, it } from "vitest";
import { chartWords } from "../../src/chart/words.js";
import { LANGS } from "../../src/latex/document-settings.js";

describe("chartWords", () => {
  it("gives German titles and recognises German and English words", () => {
    const w = chartWords("de");
    expect(w.likelihoodTitle).toBe("Eintrittswahrscheinlichkeit");
    expect(w.impactTitle).toBe("Auswirkung");
    expect(w.keyTitle).toBe("Legende");
    expect(w.total).toEqual(expect.arrayContaining(["total", "summe"]));
    expect(w.likelihood).toEqual(
      expect.arrayContaining(["likelihood", "eintrittswahrscheinlichkeit", "wahrscheinlichkeit"]),
    );
    expect(w.impact).toEqual(expect.arrayContaining(["impact", "auswirkung"]));
    expect(w.id).toContain("id");
  });

  it("uses English without lang and for an unknown lang", () => {
    expect(chartWords(undefined).keyTitle).toBe("Key");
    expect(chartWords("xx").likelihoodTitle).toBe("Likelihood");
  });

  it("has titles and lower-case words for every supported language", () => {
    for (const lang of Object.keys(LANGS)) {
      const w = chartWords(lang);
      for (const t of [w.likelihoodTitle, w.impactTitle, w.keyTitle]) expect(t).not.toBe("");
      for (const list of [w.total, w.likelihood, w.impact, w.id]) {
        for (const word of list) expect(word).toBe(word.toLowerCase());
      }
      expect(w.total).toContain("total");
    }
  });
});
