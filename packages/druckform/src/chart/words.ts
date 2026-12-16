/** Words a chart prints (titles) and recognises in its data (lower-case lists). */
export interface ChartWords {
  likelihoodTitle: string;
  impactTitle: string;
  /** Heading of the risk-matrix key. */
  keyTitle: string;
  /** Waterfall keyword for a running-total row. */
  total: string[];
  /** Default names of the risk-matrix columns. */
  likelihood: string[];
  impact: string[];
  id: string[];
}

interface LangWords {
  likelihoodTitle: string;
  impactTitle: string;
  keyTitle: string;
  total: string[];
  likelihood: string[];
  impact: string[];
}

const EN: LangWords = {
  likelihoodTitle: "Likelihood",
  impactTitle: "Impact",
  keyTitle: "Key",
  total: ["total"],
  likelihood: ["likelihood"],
  impact: ["impact"],
};

// One entry per language in LANGS (src/latex/document-settings.ts).
const WORDS: Readonly<Record<string, LangWords>> = {
  en: EN,
  de: {
    likelihoodTitle: "Eintrittswahrscheinlichkeit",
    impactTitle: "Auswirkung",
    keyTitle: "Legende",
    total: ["summe", "gesamt"],
    likelihood: ["eintrittswahrscheinlichkeit", "wahrscheinlichkeit"],
    impact: ["auswirkung"],
  },
  fr: {
    likelihoodTitle: "Probabilité",
    impactTitle: "Impact",
    keyTitle: "Légende",
    total: ["total"],
    likelihood: ["probabilité"],
    impact: ["impact"],
  },
  es: {
    likelihoodTitle: "Probabilidad",
    impactTitle: "Impacto",
    keyTitle: "Leyenda",
    total: ["total"],
    likelihood: ["probabilidad"],
    impact: ["impacto"],
  },
  it: {
    likelihoodTitle: "Probabilità",
    impactTitle: "Impatto",
    keyTitle: "Legenda",
    total: ["totale"],
    likelihood: ["probabilità"],
    impact: ["impatto"],
  },
  nl: {
    likelihoodTitle: "Waarschijnlijkheid",
    impactTitle: "Impact",
    keyTitle: "Legenda",
    total: ["totaal"],
    likelihood: ["waarschijnlijkheid"],
    impact: ["impact"],
  },
};

const merge = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])];

/** Chart words for `lang` (English when unset or unknown); English words are always recognised. */
export function chartWords(lang: string | undefined): ChartWords {
  const w = (lang !== undefined && Object.hasOwn(WORDS, lang) ? WORDS[lang] : undefined) ?? EN;
  return {
    likelihoodTitle: w.likelihoodTitle,
    impactTitle: w.impactTitle,
    keyTitle: w.keyTitle,
    total: merge(EN.total, w.total),
    likelihood: merge(EN.likelihood, w.likelihood),
    impact: merge(EN.impact, w.impact),
    id: ["id"],
  };
}
