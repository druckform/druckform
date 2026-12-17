import type { RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = { name: "block:hr", description: "Fixture rule", acceptsChildren: false };

export function render(_params: unknown, _children: string, ctx: RenderCtx): string {
  return `HR=${ctx.templateDir}`;
}
