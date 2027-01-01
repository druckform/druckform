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

// The frame is \druckformBox of the page layout.
export const preamble = String.raw`\makeatletter
\newcommand{\druckformFindingLabel}[1]{\def\@currentlabel{#1}}
\makeatother
\newenvironment{druckformFinding}[2]{%
  \begin{druckformBox}{0.6mm}{\color{druckMagenta}}%
    {\fontsize{8bp}{8bp}\fontseries{sb}\selectfont\color{druckFindingLabel}%
      \rule[-1.33bp]{0pt}{8bp}#1\par}%
    {\fontsize{13bp}{15.6bp}\bfseries\hspace{0pt}#2\par}%
    \setlength{\parskip}{1mm}\vskip-0.6mm
}{\end{druckformBox}}`;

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
