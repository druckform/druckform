import { type Component, type RenderCtx, Tex, raw } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  /** Who owns the open item; shown in parentheses after "TODO". */
  who: z.string().optional(),
});

export const meta = {
  name: "todo",
  description:
    "Inline open-item marker, e.g. :todo[check the numbers]{who=ana}. Shown in the internal profile, dropped in client; todo-summary lists them.",
  acceptsChildren: true,
  form: "inline" as const,
  example: "Revenue is :todo[confirm the figure]{who=ana} up on last year.",
  requiredTokens: ["todo"],
};

// \druckTodo also files an entry under the `tdo` list (read back by
// `todo-summary` via \@starttoc), so page numbers resolve in one render.
// The colour token `todo` compiles to the colour switch \druckTodo (style
// preamble, emitted before component preambles); \renewcommand replaces that
// switch with the box macro, while the xcolor name `druckTodo` stays defined.
// \druckTodoSummaryTitle is a \providecommand so a template can \renewcommand it.
export const preamble = `\\makeatletter
\\providecommand{\\druckTodoSummaryTitle}{Open items}
\\newcommand{\\druckTodoLabel}[1]{\\ifx\\relax#1\\relax\\else\\ (#1)\\fi}
\\newcommand{\\druckTodoEntryLine}[2]{\\textbf{TODO\\druckTodoLabel{#1}}: #2}
\\newcommand{\\l@druckTodoEntry}[2]{\\par\\noindent #1 \\dotfill\\ #2\\par}
\\renewcommand{\\druckTodo}[2]{%
  \\addcontentsline{tdo}{druckTodoEntry}{\\protect\\druckTodoEntryLine{#1}{#2}}%
  \\colorbox{druckTodo}{\\strut\\textbf{TODO\\druckTodoLabel{#1}}: #2}%
}
\\makeatother`;

export const render: Component<typeof schema> = (params, children: string, _ctx: RenderCtx) =>
  Tex`\druckTodo{${params.who ?? ""}}{${raw(children)}}`;
