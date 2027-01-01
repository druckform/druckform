import { type Component, type RenderCtx, raw, Tex } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  variant: z.enum(["info", "tip", "warn", "danger"]).default("info"),
  title: z.string(),
  /** Style token for the frame, instead of the variant's colour. */
  accent: z.string().optional(),
});

export const meta = {
  name: "callout",
  description: "A box with a title and a thin frame in the colour of its variant.",
  acceptsChildren: true,
  example: ':::callout{variant="warn" title="Heads up"}\nBody\n:::',
  requiredTokens: ["cyan", "magenta", "textQuiet", "yellow"],
};

// The frame is \druckformBox of the page layout. Only the frame has the variant's colour, as cyan
// and yellow are too light for text.
export const preamble = String.raw`\newenvironment{druckformCallout}[2]{%
  \begin{druckformBox}{0.35mm}{#1}%
    {\fontsize{11bp}{14bp}\bfseries\rule[-2.31bp]{0pt}{11bp}\hspace{0pt}#2\par}%
    \setlength{\parskip}{1mm}%
}{\end{druckformBox}}`;

const FRAME = { info: "cyan", tip: "textQuiet", warn: "yellow", danger: "magenta" } as const;

export const render: Component<typeof schema> = (params, children, ctx: RenderCtx) =>
  Tex`\begin{druckformCallout}{${raw(ctx.token(params.accent ?? FRAME[params.variant]))}}{${params.title}}
${raw(children)}
\end{druckformCallout}`;
