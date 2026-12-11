import type { RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "swatch",
  description: "Fixture: colour box using ctx.color",
  acceptsChildren: false,
  form: "leaf" as const,
  requiredTokens: ["accent"],
};

export function render(_params: Record<string, never>, _children: string, ctx: RenderCtx): string {
  return `\\colorbox{${ctx.color("warning")}}{x}`;
}
