import { type Component, type RenderCtx, raw, sanitizeLabelId, Tex } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  /** Reference type: the `ref` a component declares (`fig`, `tab`, `section`,
   *  and e.g. `finding` in a template that has a component of that type).
   *  Checked against ctx.refTypes at render time and by lint: a typo'd kind
   *  would emit a dangling \ref, which LaTeX renders as "??" with a warning
   *  rather than an error. */
  kind: z.string().default("fig"),
  /** For kind=section: the section number or its title. */
  show: z.enum(["number", "title"]).default("number"),
});

export const meta = {
  name: "ref",
  description:
    "Inline cross-reference, e.g. :ref[arch], :ref[sales]{kind=tab} for a table with an id, :ref[F-01]{kind=finding} with the consulting kit, or a heading by id or file: :ref[volumes]{kind=section} (show=title for its title).",
  acceptsChildren: true,
  form: "inline" as const,
  example: "See :ref[arch] for the layout.",
};

// No preamble: \ref is a LaTeX built-in.
export const render: Component<typeof schema> = (
  params,
  children: string,
  ctx: RenderCtx,
): string => {
  if (!ctx.refTypes.includes(params.kind)) {
    throw new Error(
      `Unknown reference type '${params.kind}'; known types: ${[...ctx.refTypes].sort().join(", ")}`,
    );
  }
  if (params.kind === "section") {
    // Target is the raw directive content (an id, `file.md` or `file.md#id`);
    // unresolved targets degrade to the already-escaped text.
    const label = ctx.resolveSection(ctx.directiveContent ?? children);
    if (label === undefined) return children;
    // The label is engine-generated (sec:<n>), so raw() is safe.
    return params.show === "title" ? Tex`\nameref{${raw(label)}}` : Tex`\ref{${raw(label)}}`;
  }
  // `children` arrives already escaped (see tokens-to-latex.ts's inline
  // dispatch) — sanitizeLabelId collapses that back to the same identifier
  // `figure` produces from the raw id, so the two labels agree. See sdk/tex.ts.
  // Both interpolations are wrapped in raw(): `kind` was just checked against
  // the template's reference types (declared by component authors, never free
  // text) and sanitizeLabelId already stripped children down to a safe charset,
  // so escaping again would be redundant, not safer.
  return Tex`\ref{${raw(params.kind)}:${raw(sanitizeLabelId(children.trim()))}}`;
};
