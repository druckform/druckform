import { type Component, escapeTeX, type RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({
  /** Heading of the version column; defaults by `lang`. */
  version: z.string().optional(),
  /** Heading of the date column; defaults by `lang`. */
  date: z.string().optional(),
  /** Heading of the change column; defaults by `lang`. */
  change: z.string().optional(),
  /** Heading of the author column (shown only when an entry has an author); defaults by `lang`. */
  author: z.string().optional(),
});

export const meta = {
  name: "changelog",
  description:
    "Version history table from the frontmatter `changelog` list (version, date, change, optional author). Headings follow `lang`; params override single headings.",
  acceptsChildren: false,
  example: "::changelog",
  form: "leaf" as const,
};

// Stands alone: a template that overrides block:table must not break ::changelog,
// so the packages and the box check are declared here, under their own names.
export const preamble = [
  "\\usepackage{booktabs}",
  "\\usepackage{tabularx}",
  "\\usepackage{xltabular}",
  "\\makeatletter",
  // Non-breaking form inside boxes (\ifinner: minipage, callout, pull quote,
  // float) and on a list item's label line (\if@inlabel: the label only
  // appears once a paragraph starts, and longtable starts none).
  "\\newif\\ifdruckChangelogNoBreak",
  "\\newcommand{\\druckChangelogCheck}{%",
  "  \\druckChangelogNoBreakfalse%",
  "  \\ifinner\\druckChangelogNoBreaktrue\\fi%",
  "  \\if@inlabel\\druckChangelogNoBreaktrue\\fi%",
  "}",
  // Spacing like the non-breaking form; \LTleft keeps the table aligned in a list.
  "\\newcommand{\\druckChangelogSetup}{%",
  "  \\setlength{\\LTpre}{\\medskipamount}%",
  "  \\setlength{\\LTpost}{\\medskipamount}%",
  "  \\setlength{\\LTleft}{\\@totalleftmargin}%",
  "  \\setlength{\\LTright}{\\fill}%",
  "}",
  "\\makeatother",
].join("\n");

type Headings = { version: string; date: string; change: string; author: string };

const HEADINGS: Record<string, Headings> = {
  en: { version: "Version", date: "Date", change: "Change", author: "Author" },
  de: { version: "Version", date: "Datum", change: "Änderung", author: "Autor" },
  fr: { version: "Version", date: "Date", change: "Modification", author: "Auteur" },
  es: { version: "Versión", date: "Fecha", change: "Cambio", author: "Autor" },
  it: { version: "Versione", date: "Data", change: "Modifica", author: "Autore" },
  nl: { version: "Versie", date: "Datum", change: "Wijziging", author: "Auteur" },
};

type Entry = Record<string, unknown>;

function isMap(v: unknown): v is Entry {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Plain text cell: a string, or a list of strings joined with ", ". Newlines (YAML
 * block scalars) become spaces; TeX-escaped. Anything else is empty.
 */
function cell(v: unknown): string {
  const text =
    typeof v === "string"
      ? v
      : Array.isArray(v) && v.every((x) => typeof x === "string")
        ? v.join(", ")
        : "";
  return escapeTeX(text.replace(/\s*\n\s*/g, " ").trim());
}

export const render: Component<typeof schema> = (params, _children, ctx: RenderCtx) => {
  const list = ctx.frontmatterData?.changelog;
  if (!Array.isArray(list)) return "";
  const entries = list.filter(isMap);
  if (entries.length === 0) return "";

  const lang = ctx.frontmatter?.lang ?? "en";
  const defaults = (Object.hasOwn(HEADINGS, lang) ? HEADINGS[lang] : undefined) ?? HEADINGS.en;
  const h: Headings = { ...(defaults as Headings) };
  for (const key of ["version", "date", "change", "author"] as const) {
    const override = params[key];
    if (override !== undefined) h[key] = override;
  }

  const withAuthor = entries.some((e) => cell(e.author) !== "");
  const cols = withAuthor ? "@{}llXl@{}" : "@{}llX@{}";
  const headCells = [h.version, h.date, h.change, ...(withAuthor ? [h.author] : [])];
  const header = `${headCells.map(escapeTeX).join(" & ")} \\\\`;
  const body = entries
    .map((e) => {
      const cells = [cell(e.version), cell(e.date), cell(e.change)];
      if (withAuthor) cells.push(cell(e.author));
      return `${cells.join(" & ")} \\\\`;
    })
    .join("\n");

  // Non-breaking form: usable inside boxes. \noindent: inner contexts such as
  // floats and parboxes keep \parindent, which would indent the table and overfill it.
  const fallback = [
    `\\noindent\\begin{tabularx}{\\linewidth}{${cols}}`,
    "\\toprule",
    header,
    "\\midrule",
    body,
    "\\bottomrule",
    "\\end{tabularx}",
  ].join("\n");

  // Page-breaking form: header repeated on every page, no rule at a page break.
  const breaking = [
    "{\\druckChangelogSetup",
    `\\begin{xltabular}{\\linewidth}{${cols}}`,
    "\\toprule",
    header,
    "\\midrule",
    "\\endfirsthead",
    "\\toprule",
    header,
    "\\midrule",
    "\\endhead",
    "\\bottomrule",
    "\\endlastfoot",
    body,
    "\\end{xltabular}}",
  ].join("\n");

  // Cells must stay escapeTeX'd plain text: TeX skips the unused branch with its
  // conditional scanner, and raw TeX holding \if… tokens would unbalance it.
  return `\\par\\druckChangelogCheck\\ifdruckChangelogNoBreak\n${fallback}\n\\else\n${breaking}\n\\fi`;
};
