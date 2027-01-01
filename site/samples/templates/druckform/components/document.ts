import { type BlockElement, type DocumentLayout, escapeTeX, type RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "document",
  description: "Page layout of the druckform brand",
  acceptsChildren: true,
  requiredTokens: ["cyan", "text", "textQuiet", "watermark"],
};

// Sizes are in bp, the point of design programs (1/72 inch). TeX's own pt is a little smaller.

interface TextStyle {
  size: number;
  /** Distance from one line to the next. */
  leading: number;
}

const TITLE: TextStyle = { size: 26, leading: 26 * 1.08 };
const BODY: TextStyle = { size: 10.5, leading: 10.5 * 1.55 };
/** The gap above and below is measured to a line that is as high as the text. */
const SUBTITLE: TextStyle = { size: 10, leading: 10 };
/** Distance between the lines of a subtitle that needs more than one. */
const SUBTITLE_LEADING = 14;
const FOOTER: TextStyle = { size: 8, leading: 8 };

const BP_PER_MM = 72 / 25.4;
/** Space between two paragraphs, in mm. */
const PARAGRAPH_GAP = 3;

const bp = (n: number): string => `${n.toFixed(3)}bp`;
const fontsize = (s: TextStyle): string =>
  `\\fontsize{${bp(s.size)}}{${bp(s.leading)}}\\selectfont`;

/**
 * Space from the baseline to the lower edge of a line that is `leading` high. Archivo reaches
 * 0.878 above and 0.210 below the baseline; what is left of the leading goes half above, half below.
 */
const below = (s: TextStyle): number => s.leading / 2 - 0.334 * s.size;

/**
 * `text` with its first and last line exactly `leading` high, through invisible rules. The spaces
 * without width let TeX hyphenate a word beside such a rule.
 */
function lines(s: TextStyle, text: string): string {
  const strut = `\\rule[${bp(-below(s))}]{0pt}{${bp(s.leading)}}`;
  return `${strut}\\hspace{0pt}${escapeTeX(text)}\\nobreak\\hspace{0pt}${strut}\\par`;
}

/** Archivo and Martian Mono. The Docker image has neither, so the files come with the template. */
function fonts(ctx: RenderCtx): string[] {
  const path = `Path=${ctx.asset("fonts")}/,Extension=.ttf`;
  return [
    `\\setmainfont{Archivo}[${path},UprightFont=*-Regular,ItalicFont=*-Italic,BoldFont=*-Bold,`,
    "  BoldItalicFont=*-Bold,BoldItalicFeatures={FakeSlant=0.2},FontFace={sb}{n}{*-SemiBold}]",
    // Martian Mono is large for its size: scaled, it matches Archivo in a line of text.
    `\\setmonofont{MartianMono}[${path},Scale=0.86,UprightFont=*-Regular,BoldFont=*-Bold,`,
    "  ItalicFont=*-Regular,ItalicFeatures={FakeSlant=0.2},",
    "  BoldItalicFont=*-Bold,BoldItalicFeatures={FakeSlant=0.2}]",
    `\\newfontfamily\\druckformTitleFont{Archivo-Title}[${path}]`,
  ];
}

/** Left-aligned text with a gap between paragraphs, and the sizes that components use. */
function text(): string[] {
  return [
    "\\usepackage{etoolbox}",
    "\\color{druckText}",
    "\\makeatletter",
    `\\renewcommand{\\normalsize}{\\@setfontsize\\normalsize{${bp(BODY.size)}}{${bp(BODY.leading)}}%`,
    "  \\abovedisplayskip 10bp plus 2bp minus 5bp\\belowdisplayskip\\abovedisplayskip",
    "  \\abovedisplayshortskip 0bp plus 3bp\\belowdisplayshortskip 6bp plus 3bp minus 3bp}",
    "\\renewcommand{\\small}{\\@setfontsize\\small{9.5bp}{13.5bp}}",
    "\\renewcommand{\\footnotesize}{\\@setfontsize\\footnotesize{8.5bp}{12bp}}",
    "\\renewcommand{\\large}{\\@setfontsize\\large{12.5bp}{17bp}}",
    "\\renewcommand{\\Large}{\\@setfontsize\\Large{15bp}{19bp}}",
    "\\normalsize",
    `\\AtBeginDocument{\\raggedright\\setlength{\\parskip}{${PARAGRAPH_GAP}mm}}`,
    // For boxes, where LaTeX justifies text again.
    "\\setlength{\\emergencystretch}{3em}",
    // The gap between paragraphs is already above a list.
    "\\def\\@listI{\\leftmargin\\leftmargini\\topsep\\z@\\parsep 3bp\\itemsep\\z@}",
    "\\let\\@listi\\@listI\\@listi",
    "\\def\\@listii{\\leftmargin\\leftmarginii\\labelwidth\\leftmarginii",
    "  \\advance\\labelwidth-\\labelsep\\topsep\\z@\\parsep 3bp\\itemsep\\z@}",
    // No paragraph gaps between the entries of a table of contents or another generated list.
    "\\let\\druckformStartToc\\@starttoc",
    "\\renewcommand{\\@starttoc}[1]{{\\parskip\\z@skip\\vskip3mm\\druckformStartToc{#1}}}",
    "\\setlength{\\medskipamount}{3mm}",
    // The caption of a table belongs closer to it than to the text above.
    "\\AtBeginDocument{\\patchcmd{\\LT@makecaption}{\\vskip\\baselineskip}{\\vskip2mm}{}{}}",
    // Numbers in formulas and on the axes of charts.
    "\\AtBeginDocument{\\DeclareSymbolFont{druckformDigits}{TU}{\\rmdefault}{m}{n}",
    "  \\@tfor\\druckformDigit:=0123456789\\do{\\expandafter\\DeclareMathSymbol",
    "    \\expandafter{\\druckformDigit}{\\mathalpha}{druckformDigits}{\\expandafter`\\druckformDigit}}",
    "  \\DeclareMathSymbol{.}{\\mathord}{druckformDigits}{`.}",
    "  \\DeclareMathSymbol{,}{\\mathpunct}{druckformDigits}{`,}}",
    "\\makeatother",
  ];
}

/**
 * \begin{druckformBox}{frame width}{colour command}: the frame of findings and callouts. The
 * content is collected in a box and framed at the end. What doesn't fit on the page moves to the
 * next one as a whole. Only a very tall box is split, with a frame on each page.
 */
const BOX = String.raw`\makeatletter
\newsavebox{\druckformBoxContent}
% One frame: 4 mm padding above and below, 5 mm at the sides. The depth of a text line makes the
% space below it the same as below text.
\newcommand{\druckformFrame}[1]{{%
  \setlength{\parskip}{0pt}\nointerlineskip\noindent
  \setlength{\fboxrule}{\druckformBoxRule}\setlength{\fboxsep}{0pt}\druckformBoxColor
  \raisebox{\dimexpr\depth-\dp\strutbox}[\dimexpr\totalheight-\dp\strutbox][\dp\strutbox]{%
    \fbox{\vtop{\kern4mm\hbox{\kern5mm\normalcolor#1\kern5mm}\kern4mm}}}\par}}
\newcommand{\druckformFrames}{%
  \ifdim\dimexpr\ht\druckformBoxContent+8mm+\druckformBoxRule*2>0.8\textheight
    % The penalty makes TeX add the space above the box to \pagetotal.
    \nobreak
    \dimen@\ifdim\pagegoal=\maxdimen\textheight\else\dimexpr\pagegoal-\pagetotal\relax\fi
    % Too tall for what is left of this page, so the first frame moves on, with its heading.
    \ifdim\dimen@<50mm\dimen@0.8\textheight\fi
    \druckformSplit
  \else
    \druckformFrame{\box\druckformBoxContent}%
  \fi}
\newcommand{\druckformSplit}{%
  \ifdim\dimexpr\ht\druckformBoxContent+8mm+\druckformBoxRule*2>\dimen@
    \vbadness\@M\setbox\tw@\vsplit\druckformBoxContent to\dimexpr\dimen@-8mm-\druckformBoxRule*2\relax
    \druckformFrame{\vbox{\unvbox\tw@}}\break
    \dimen@\textheight
    \expandafter\druckformSplit
  \else
    \druckformFrame{\box\druckformBoxContent}%
  \fi}
\newenvironment{druckformBox}[2]{%
  \par\if@nobreak\vskip5mm\else\addvspace{7.5mm}\fi
  \def\druckformBoxRule{#1}\def\druckformBoxColor{#2}%
  \setbox\druckformBoxContent\vbox\bgroup
    \hsize\dimexpr\linewidth-10mm-\druckformBoxRule*2\relax
    \columnwidth\hsize\textwidth\hsize\@parboxrestore\raggedright
    % Footnotes go to the end of the frame and figures stay where they are, as a box can't
    % hand them to the page.
    \def\@mpfn{mpfootnote}\def\thempfn{\thempfootnote}\c@mpfootnote\z@
    \let\@footnotetext\@mpfootnotetext
    \renewenvironment{figure}[1][]{\par\def\@captype{figure}\centering}{\par}%
    \setlength{\parskip}{0pt}%
}{%
    % The last line gets the depth of a text line. A table is deeper, and its depth counts as height.
    \par\ifdim\prevdepth>-\@m\p@
      \kern\ifdim\prevdepth<\dp\strutbox\dimexpr\dp\strutbox-\prevdepth\relax\else\z@\fi
    \fi
    \ifvoid\@mpfootins\else\vskip\skip\@mpfootins\footnoterule\unvbox\@mpfootins\fi
  \egroup
  \@nobreakfalse\everypar{}%
  \druckformFrames
  \addvspace{3.5mm}}
\makeatother`;

/**
 * A heading command with `above` and `after` mm of space. LaTeX adds the paragraph gap to both
 * and measures between baselines, so that is taken off here.
 */
function heading(name: string, level: number, s: TextStyle, above: number, after: number): string {
  const before = above * BP_PER_MM + below(BODY) - below(s);
  const behind = after * BP_PER_MM + below(s) - below(BODY);
  const skip = (n: number): string => `\\dimexpr${bp(n)}-\\parskip\\relax`;
  return [
    `\\renewcommand{\\${name}}{\\@startsection{${name}}{${level}}{\\z@}{${skip(before)}}{1sp}`,
    // \@startsection takes a negative space below as a wish for a heading in the line.
    `  {\\druckformHeading{${skip(behind)}}{${fontsize(s)}}}}`,
  ].join("%\n");
}

function headings(): string[] {
  return [
    "\\makeatletter",
    // The space without width lets TeX hyphenate the first word.
    "\\let\\druckformHangFrom\\@hangfrom",
    "\\newcommand{\\druckformHeading}[3]{\\def\\@hangfrom##1{\\druckformHangFrom{##1}\\hspace{0pt}}%",
    "  \\normalfont#2\\bfseries#3\\par\\nobreak\\vskip#1\\relax}",
    heading("section", 1, { size: 15, leading: 19 }, 10, 2),
    heading("subsection", 2, { size: 11, leading: 14 }, 8, 2),
    heading("subsubsection", 3, { size: 10.5, leading: 14 }, 6, 2),
    "\\makeatother",
  ];
}

/** Confidentiality on the left, page number on the right, lower edge 12 mm above the page's. */
function footer(fm: Record<string, string>): string[] {
  const left = escapeTeX(fm.confidentiality ?? "");
  return [
    "\\makeatletter",
    `\\newcommand{\\druckformFooter}{\\normalfont${fontsize(FOOTER)}\\color{druckTextQuiet}%`,
    `  ${left}\\hfil\\thepage}`,
    "\\renewcommand{\\ps@plain}{\\let\\@mkboth\\@gobbletwo\\let\\@oddhead\\@empty",
    "  \\let\\@evenhead\\@empty\\let\\@oddfoot\\druckformFooter\\let\\@evenfoot\\druckformFooter}",
    "\\makeatother",
    "\\pagestyle{plain}",
    "\\AtBeginDocument{\\setlength{\\footskip}{\\dimexpr\\paperheight-1in-\\voffset-\\topmargin",
    `  -\\headheight-\\headsep-\\textheight-12mm-${bp(below(FOOTER))}\\relax}}`,
  ];
}

/** Accent line, title, subtitle, author and date, rendered only when a `title` is supplied. */
function titleBlock(fm: Record<string, string>): string[] {
  if (!fm.title) return [];
  const cover = fm.cover === "true";
  const quiet = [fm.subtitle, fm.author, fm.date].filter((s): s is string => !!s);
  return [
    ...(cover ? ["\\thispagestyle{empty}"] : []),
    // One box, so that its upper edge is the upper edge of the text area.
    "\\noindent\\vbox{\\raggedright\\setlength{\\parskip}{0pt}",
    "\\hbox{\\color{druckCyan}\\rule{16mm}{1.4mm}}\\kern6mm\\nointerlineskip",
    `{\\druckformTitleFont${fontsize(TITLE)}${lines(TITLE, fm.title)}}`,
    ...quiet.map(
      (s) =>
        `\\kern2mm\\nointerlineskip{${fontsize({ ...SUBTITLE, leading: SUBTITLE_LEADING })}\\color{druckTextQuiet}` +
        `${lines(SUBTITLE, s)}}`,
    ),
    "}\\par",
    cover ? "\\clearpage" : `\\vspace{${8 - PARAGRAPH_GAP}mm}`,
  ];
}

/** As in `base`: a template that extends this one can redefine \druckWatermarkMark. */
function watermark(fm: Record<string, string>, ctx: RenderCtx): string[] {
  if (ctx.profile !== "internal" || !fm.watermark) return [];
  return [
    "\\newcommand{\\druckWatermarkMark}[1]{%",
    "  \\put(0.5\\paperwidth,-0.5\\paperheight){\\makebox(0,0){%",
    "    \\rotatebox{45}{\\fontsize{96}{96}\\selectfont\\bfseries\\color{druckWatermark}#1}}}}",
    `\\AddToHook{shipout/background}{\\druckWatermarkMark{${escapeTeX(fm.watermark)}}}`,
  ];
}

export function render(
  _params: unknown,
  _children: string,
  ctx: RenderCtx,
  element?: BlockElement | DocumentLayout,
): string {
  if (element?.kind !== "document") return "DRUCKFORM_BODY";
  const fm = ctx.frontmatter ?? {};
  const toc = fm.toc === "true" ? ["\\tableofcontents", "\\clearpage"] : [];
  return [
    element.stylePreamble,
    ...fonts(ctx),
    ...text(),
    ...headings(),
    BOX,
    ...footer(fm),
    ...watermark(fm, ctx),
    element.componentPreamble,
    "\\begin{document}",
    ...titleBlock(fm),
    ...toc,
    "DRUCKFORM_BODY",
    "\\end{document}",
  ]
    .filter((s) => s.length > 0)
    .join("\n");
}
