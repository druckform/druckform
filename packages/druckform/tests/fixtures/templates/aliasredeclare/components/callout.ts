import type { RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  title: z.string(),
  variant: z.string().default("info"),
  accent: z.string().optional(),
});
export const meta = {
  name: "callout",
  description: "Fixture: child callout override",
  acceptsChildren: true,
};

export function render(
  params: { title: string; variant: string },
  children: string,
  _ctx: RenderCtx,
): string {
  return `\\childCallout{${params.variant}}{${params.title}}\n${children}`;
}
