import { type Component, escapeTeX, type RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  /** Append the page of each term's first use. */
  pages: z.enum(["true", "false"]).default("false"),
});

export const meta = {
  name: "glossary",
  description:
    "Glossary of the terms marked with :term[...] in the document, sorted, with definitions from the frontmatter `glossary` files. pages=true adds the page of each term's first use.",
  acceptsChildren: false,
  form: "leaf" as const,
  example: "::glossary{pages=true}",
};

export const render: Component<typeof schema> = (params, _children, ctx: RenderCtx): string => {
  const entries = ctx.glossary.entries;
  if (entries.length === 0) return "";
  // Only the first ::glossary owns the link targets; a repeat must not redefine them.
  const own = ctx.glossary.claimTargets();
  const items = entries.map((e) => {
    const head = own ? `\\hypertarget{${e.target}}{${escapeTeX(e.key)}}` : escapeTeX(e.key);
    // The guard drops the page when the label never reached the output.
    const page =
      params.pages === "true" && e.useLabel
        ? `\\ifcsname r@${e.useLabel}\\endcsname, \\druckPageRefText~\\pageref{${e.useLabel}}\\fi`
        : "";
    return `\\item[${head}] ${escapeTeX(e.definition)}${page}`;
  });
  return `\\begin{description}\n${items.join("\n")}\n\\end{description}`;
};
