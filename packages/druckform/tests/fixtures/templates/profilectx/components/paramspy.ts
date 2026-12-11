import type { RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({}).passthrough();
export const meta = {
  name: "paramspy",
  description: "Fixture: prints the sorted param keys it receives",
  acceptsChildren: true,
  form: "container" as const,
};

export function render(params: Record<string, string>, children: string, _ctx: RenderCtx): string {
  return `KEYS=${Object.keys(params).sort().join(",")}\n${children}`;
}
