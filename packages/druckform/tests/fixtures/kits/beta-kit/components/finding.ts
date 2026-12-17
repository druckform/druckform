import { type Component, raw, Tex } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({ id: z.string(), title: z.string() });

export const meta = {
  name: "finding",
  description: "Fixture: beta's finding.",
  acceptsChildren: true,
  ref: "finding",
};

export const render: Component<typeof schema> = (params, children, ctx) =>
  Tex`\betaFinding{${params.title}}\label{${raw(ctx.label(params.id))}}
${raw(children)}`;
