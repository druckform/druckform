import { type Component, type RenderCtx, glossaryKey } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  /** Headword to look up when it differs from the visible text. */
  key: z.string().optional(),
});

export const meta = {
  name: "term",
  description:
    "Inline glossary term, e.g. :term[API] or :term[interfaces]{key=API}. Marks the first use and links to the ::glossary entry; plain in headings, table headers, captions and link text.",
  acceptsChildren: true,
  form: "inline" as const,
  example: "The :term[API] is documented.",
};

export const preamble = [
  "\\providecommand{\\druckTermFirst}[1]{\\textit{#1}}",
  "\\providecommand{\\druckTerm}[1]{#1}",
].join("\n");

export const render: Component<typeof schema> = (
  params,
  children: string,
  ctx: RenderCtx,
): string => {
  const key = glossaryKey(ctx.directiveContent ?? "", params.key);
  const entry = ctx.glossary.lookup(key);
  if (!entry) return children;
  const use = ctx.glossary.use(key, ctx.plainContext === true);
  if (ctx.plainContext) return children;
  // Labels and targets are engine-generated (druckgls…:<n>); children arrive escaped.
  const core = `${use.first ? "\\druckTermFirst{" : "\\druckTerm{"}${children}}`;
  const anchored = use.label ? `\\phantomsection\\label{${use.label}}${core}` : core;
  return ctx.glossary.hasGlossary ? `\\hyperlink{${entry.target}}{${anchored}}` : anchored;
};
