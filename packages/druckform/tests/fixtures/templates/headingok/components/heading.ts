import type { BlockElement, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "block:heading",
  description: "heading override that emits the element id as a label",
  acceptsChildren: true,
};

export function render(
  _params: unknown,
  children: string,
  _ctx: RenderCtx,
  el?: BlockElement,
): string {
  if (!el || el.kind !== "heading") return children;
  return `\\section{${children}}\\label{${el.id}}`;
}
