import type { RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "wh",
  description: "Fixture: prints the folder of the template that defines it",
  acceptsChildren: false,
  form: "inline" as const,
};

export function render(_params: Record<string, never>, _children: string, ctx: RenderCtx): string {
  return `WH=${ctx.templateDir}`;
}
