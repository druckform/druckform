import { type Component, type RenderCtx, raw, Tex } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  severity: z.enum(["critical", "high", "medium", "low"]),
  /** Chosen by the author, e.g. "F-01", and printed by :ref[F-01]{kind=finding}. */
  id: z.string(),
  title: z.string(),
});

export const meta = {
  name: "finding",
  description: "An audit finding in a magenta frame, with severity, id, title and details.",
  acceptsChildren: true,
  ref: "finding",
  example:
    ':::finding{severity="high" id="F-01" title="Session tokens never expire"}\n' +
    ":::impact\nA stolen token grants access until the user logs out.\n:::\n:::",
  requiredTokens: ["findingLabel", "magenta"],
};

// The content is collected in a box and framed at the end. A finding that doesn't fit on the page
// moves to the next one as a whole. Only a very tall one is split, with a frame on each page.
export const preamble = String.raw`\makeatletter
\newsavebox{\druckformFindingBox}
\newcommand{\druckformFindingLabel}[1]{\def\@currentlabel{#1}}
% One frame: 0.6 mm wide, 4 mm padding above and below, 5 mm at the sides. The depth of a text line
% makes the space below it the same as below text.
\newcommand{\druckformFindingFrame}[1]{{%
  \setlength{\parskip}{0pt}\nointerlineskip\noindent
  \setlength{\fboxrule}{0.6mm}\setlength{\fboxsep}{0pt}\color{druckMagenta}%
  \raisebox{\dimexpr\depth-\dp\strutbox}[\dimexpr\totalheight-\dp\strutbox][\dp\strutbox]{%
    \fbox{\vtop{\kern4mm\hbox{\kern5mm\normalcolor#1\kern5mm}\kern4mm}}}\par}}
\newcommand{\druckformFindingFrames}{%
  \ifdim\dimexpr\ht\druckformFindingBox+9.2mm>0.8\textheight
    % The penalty makes TeX add the space above the finding to \pagetotal.
    \nobreak
    \dimen@\ifdim\pagegoal=\maxdimen\textheight\else\dimexpr\pagegoal-\pagetotal\relax\fi
    % Too tall for what is left of this page, so the first frame moves on, with its heading.
    \ifdim\dimen@<50mm\dimen@0.8\textheight\fi
    \druckformFindingSplit
  \else
    \druckformFindingFrame{\box\druckformFindingBox}%
  \fi}
\newcommand{\druckformFindingSplit}{%
  \ifdim\dimexpr\ht\druckformFindingBox+9.2mm>\dimen@
    \vbadness\@M\setbox\tw@\vsplit\druckformFindingBox to\dimexpr\dimen@-9.2mm\relax
    \druckformFindingFrame{\vbox{\unvbox\tw@}}\break
    \dimen@\textheight
    \expandafter\druckformFindingSplit
  \else
    \druckformFindingFrame{\box\druckformFindingBox}%
  \fi}
\newenvironment{druckformFinding}[2]{%
  \par\if@nobreak\vskip5mm\else\addvspace{7.5mm}\fi
  \setbox\druckformFindingBox\vbox\bgroup
    \hsize\dimexpr\linewidth-11.2mm\relax\columnwidth\hsize\textwidth\hsize\@parboxrestore\raggedright
    % Footnotes go to the end of the frame and figures stay where they are, as a box can't
    % hand them to the page.
    \def\@mpfn{mpfootnote}\def\thempfn{\thempfootnote}\c@mpfootnote\z@
    \let\@footnotetext\@mpfootnotetext
    \renewenvironment{figure}[1][]{\par\def\@captype{figure}\centering}{\par}%
    \setlength{\parskip}{0pt}%
    {\fontsize{8bp}{8bp}\fontseries{sb}\selectfont\color{druckFindingLabel}%
      \rule[-1.33bp]{0pt}{8bp}#1\par}%
    {\fontsize{13bp}{15.6bp}\bfseries\hspace{0pt}#2\par}%
    \setlength{\parskip}{1mm}\vskip-0.6mm
}{%
    \par\ifdim\prevdepth>-\@m\p@\kern\dimexpr\dp\strutbox-\prevdepth\relax\fi
    \ifvoid\@mpfootins\else\vskip\skip\@mpfootins\footnoterule\unvbox\@mpfootins\fi
  \egroup
  \@nobreakfalse\everypar{}%
  \druckformFindingFrames
  \addvspace{3.5mm}}
\makeatother`;

const SEVERITY_LABEL = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
} as const;

export const render: Component<typeof schema> = (params, children, ctx: RenderCtx) => {
  // The entry for ::findings-summary has the kit's form.
  return Tex`\begin{druckformFinding}{Finding ${params.id}, severity ${params.severity}}{${params.title}}
\druckformFindingLabel{${params.id}}\label{${raw(ctx.label(params.id))}}
\addcontentsline{fnd}{finding}{\protect\findingentry{${params.id}}{${raw(SEVERITY_LABEL[params.severity])}}{${params.title}}}
${raw(children)}
\end{druckformFinding}`;
};
