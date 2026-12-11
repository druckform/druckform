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

// \druckTodoBox also files an entry under the `tdo` list (read back by
// `todo-summary` via \@starttoc), so page numbers resolve in one render.
// The box macro is \druckTodoBox: \druckTodo is the colour-token macro the
// style compiler emits for the `todo` token, and must stay untouched.
// \druckTodoSummaryTitle is a \providecommand so a template can \renewcommand it.
//
// A todo inside a heading is copied into the .toc, so the box must be robust
// (written unexpanded), must not file a second entry when the TOC is read back
// (\@starttoc is wrapped to set the Quiet switch), and needs a plain-text
// alternative for PDF bookmarks (\texorpdfstring).
export const preamble = `\\makeatletter
\\providecommand{\\druckTodoSummaryTitle}{Open items}
\\newif\\ifdruckTodoQuiet
\\let\\druckTodoOrigStarttoc\\@starttoc
\\def\\@starttoc#1{\\begingroup\\druckTodoQuiettrue\\druckTodoOrigStarttoc{#1}\\endgroup}
\\newcommand{\\druckTodoLabel}[1]{\\ifx\\relax#1\\relax\\else\\ (#1)\\fi}
\\newcommand{\\druckTodoEntryLine}[2]{\\textbf{TODO\\druckTodoLabel{#1}}: #2}
\\newcommand{\\l@druckTodoEntry}[2]{\\par\\noindent #1 \\dotfill\\ #2\\par}
\\DeclareRobustCommand{\\druckTodoBox}[2]{%
  \\texorpdfstring{%
    \\ifdruckTodoQuiet\\else
      \\addcontentsline{tdo}{druckTodoEntry}{\\protect\\druckTodoEntryLine{#1}{#2}}%
    \\fi
    \\colorbox{druckTodo}{\\strut\\textbf{TODO\\druckTodoLabel{#1}}: #2}%
  }{TODO: #2}%
}
\\makeatother`;

export const render: Component<typeof schema> = (params, children: string, _ctx: RenderCtx) =>
  Tex`\druckTodoBox{${params.who ?? ""}}{${raw(children)}}`;
