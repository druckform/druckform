import type { Component, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});

export const meta = {
  name: "todo-summary",
  description:
    "Generated list of every todo in the document, with page numbers. Internal profile only; empty in client.",
  acceptsChildren: false,
  form: "leaf" as const,
  example: "::todo-summary",
};

// The `todo` component's preamble defines \druckTodoSummaryTitle and the list
// entry format; both components are registered together in the base template.
export const render: Component<typeof schema> = (_params, _children, ctx: RenderCtx) => {
  if (ctx.profile !== "internal") return "";
  return "\\makeatletter\\section*{\\druckTodoSummaryTitle}\\@starttoc{tdo}\\makeatother";
};
