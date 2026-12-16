import type { NumberFormat } from "../chart/numbers.js";
import { escapeTeX } from "../sdk/tex.js";
import { ENGINE_CORE } from "./composer.js";

/** Supported `lang` frontmatter codes → babel package option. */
export const LANGS: Readonly<Record<string, string>> = {
  en: "english",
  de: "ngerman",
  fr: "french",
  es: "spanish,es-tabla", // es-tabla: "Tabla" rather than babel's default "Cuadro"
  it: "italian",
  nl: "dutch",
};

/** Languages that write a decimal comma; the default `numberformat` for them is `comma`. */
const DECIMAL_COMMA_LANGS = new Set(["de", "fr", "es", "it", "nl"]);

export interface DocumentSettings {
  /** Babel option, when `lang` is set and valid. */
  babel?: string;
  /** `figure-numbering: section` — figures and tables restart per section. */
  sectionNumbering: boolean;
  /** Decimal separator for chart data and output: frontmatter `numberformat`, else by `lang`. */
  numberFormat: NumberFormat;
  /** Frontmatter errors; lint and render report them verbatim. */
  errors: string[];
}

/** Derive document-wide settings from (defaults-applied) frontmatter. */
export function documentSettings(frontmatter: Record<string, string>): DocumentSettings {
  const errors: string[] = [];
  let babel: string | undefined;
  const lang = frontmatter.lang;
  if (lang !== undefined && lang !== "") {
    if (Object.hasOwn(LANGS, lang)) babel = LANGS[lang];
    else errors.push(`unknown lang '${lang}' (supported: ${Object.keys(LANGS).join(", ")})`);
  }
  let sectionNumbering = false;
  const numbering = frontmatter["figure-numbering"];
  if (numbering !== undefined && numbering !== "") {
    if (numbering === "section") sectionNumbering = true;
    else if (numbering !== "global") errors.push("figure-numbering must be 'global' or 'section'");
  }
  let numberFormat: NumberFormat =
    lang !== undefined && DECIMAL_COMMA_LANGS.has(lang) ? "comma" : "point";
  const nf = frontmatter.numberformat;
  if (nf !== undefined && nf !== "") {
    if (nf === "comma" || nf === "point") numberFormat = nf;
    else errors.push("numberformat must be 'comma' or 'point'");
  }
  return { ...(babel !== undefined && { babel }), sectionNumbering, numberFormat, errors };
}

/**
 * Engine core with the babel line inserted when `babel` is set; equals ENGINE_CORE otherwise.
 * `shorthands=off` keeps characters like `"`, `<`, `>`, `'` literal in prose.
 */
export function engineCore(babel?: string): string {
  if (!babel) return ENGINE_CORE;
  const fontspec = "\\usepackage{fontspec}";
  return ENGINE_CORE.replace(fontspec, `${fontspec}\n\\usepackage[shorthands=off,${babel}]{babel}`);
}

/** `\counterwithin` lines, or "" for global numbering. */
export function numberingPreamble(sectionNumbering: boolean): string {
  return sectionNumbering
    ? "\\counterwithin{figure}{section}\n\\counterwithin{table}{section}"
    : "";
}

/** One `\hypersetup{…}` line with the PDF Info entries set in frontmatter, or "" when none are. */
export function pdfMetadata(frontmatter: Record<string, string>): string {
  const keys: [string, string][] = [
    ["pdftitle", "title"],
    ["pdfauthor", "author"],
    ["pdfsubject", "subtitle"],
    ["pdfkeywords", "keywords"],
  ];
  const parts: string[] = [];
  for (const [option, key] of keys) {
    // A blank line would put \par into \hypersetup, so whitespace is collapsed.
    const value = frontmatter[key]?.replace(/\s+/g, " ").trim();
    if (value) parts.push(`${option}={${escapeTeX(value)}}`);
  }
  const lang = frontmatter.lang;
  if (lang !== undefined && Object.hasOwn(LANGS, lang)) parts.push(`pdflang={${lang}}`);
  return parts.length > 0 ? `\\hypersetup{${parts.join(",")}}` : "";
}
