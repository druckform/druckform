import type { BlockElement, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "block:heading",
  description: "heading override that ignores the element id",
  acceptsChildren: true,
};

export function render(
  _params: unknown,
  children: string,
  _ctx: RenderCtx,
  element?: BlockElement,
): string {
  if (!element || element.kind !== "heading") return children;
  return `\\section{${children}}`;
}
