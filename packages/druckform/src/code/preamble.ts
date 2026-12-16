/**
 * Code macros and colours the engine always emits (after the style, with the component
 * preambles), so inline code and a `block:codeblock` override work whatever the
 * template defines. `block:codeblock` adds only what is Verbatim-specific.
 */

/** Fallback colours: \providecolor keeps a style's codeKeyword (druckCodeKeyword) etc. */
const COLOURS: Record<string, string> = {
  Keyword: "8B1A8B",
  String: "0A7A2F",
  Comment: "6A737D",
  Number: "0550AE",
  Function: "6F42C1",
  Type: "B35900",
  Meta: "1A5FB4",
  Variable: "953800",
  Added: "116329",
  Removed: "B3261E",
};

export const CODE_PREAMBLE = [
  ...Object.entries(COLOURS).map(([g, hex]) => `\\providecolor{druckCode${g}}{HTML}{${hex}}`),
  // Marked-line band: the style's codeHighlight, else a light accent, else light yellow.
  "\\makeatletter",
  "\\@ifundefinedcolor{druckCodeHighlight}{\\@ifundefinedcolor{druckAccent}{\\definecolor{druckCodeHighlight}{HTML}{FFF3B0}}{\\colorlet{druckCodeHighlight}{druckAccent!12!white}}}{}",
  "\\makeatother",
  // Wraps every token's text. Plain by default (inline code); a Verbatim may \\let it
  // to a wrapper that allows line breaks inside the token (fvextra: \\FancyVerbBreakStart).
  "\\providecommand{\\druckCodeWrap}[1]{#1}",
  // One token: \druckCode{Group}{text}; comments are italic.
  "\\providecommand{\\druckCode}[2]{\\csname druckCodeStyle#1\\endcsname{#2}}",
  ...Object.keys(COLOURS).map((g) =>
    g === "Comment"
      ? `\\providecommand{\\druckCodeStyle${g}}[1]{\\textcolor{druckCode${g}}{\\itshape\\druckCodeWrap{#1}}}`
      : `\\providecommand{\\druckCodeStyle${g}}[1]{\\textcolor{druckCode${g}}{\\druckCodeWrap{#1}}}`,
  ),
  "\\providecommand{\\druckCodeBS}{\\char92\\relax}",
  "\\providecommand{\\druckCodeLB}{\\char123\\relax}",
  "\\providecommand{\\druckCodeRB}{\\char125\\relax}",
  // Inline code; a template may restyle it.
  "\\providecommand{\\druckInlineCode}[1]{\\texttt{#1}}",
].join("\n");
