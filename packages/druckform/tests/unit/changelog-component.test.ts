import { describe, expect, it } from "vitest";
import { escapeTeX } from "../../src/sdk/tex.js";
import type { FrontmatterValue } from "../../src/sdk/types.js";
import { renderComponent } from "../helpers/render-component.js";

const SRC = "templates/base/components/changelog.ts";

function render(
  changelog: FrontmatterValue | undefined,
  opts: { lang?: string; params?: Record<string, unknown> } = {},
): Promise<string> {
  const frontmatterData: Record<string, FrontmatterValue> =
    changelog === undefined ? {} : { changelog };
  const frontmatter: Record<string, string> = opts.lang ? { lang: opts.lang } : {};
  return renderComponent(SRC, opts.params ?? {}, { ctx: { frontmatterData, frontmatter } });
}

const TWO = [
  { version: "1.0", date: "2026-12-01", change: "First draft" },
  { version: "1.1", date: "2026-12-11", change: "Review" },
];

describe("::changelog", () => {
  it("renders a header and one row per entry, without an author column", async () => {
    const out = await render(TWO);
    expect(out).toContain("Version & Date & Change \\\\");
    expect(out).toContain("1.0 & 2026-12-01 & First draft \\\\");
    expect(out).toContain("1.1 & 2026-12-11 & Review \\\\");
    expect(out).not.toContain("Author");
    expect(out).toContain("{@{}llX@{}}");
    // Written order is kept.
    expect(out.indexOf("First draft")).toBeLessThan(out.indexOf("Review"));
  });

  it("adds an author column when any entry has an author", async () => {
    const out = await render([
      { version: "1.0", change: "First draft", author: "J. Doe" },
      { version: "1.1", date: "2026-12-11", change: "Review" },
    ]);
    expect(out).toContain("Version & Date & Change & Author \\\\");
    expect(out).toContain("1.0 &  & First draft & J. Doe \\\\");
    expect(out).toContain("1.1 & 2026-12-11 & Review &  \\\\");
    expect(out).toContain("{@{}llXl@{}}");
  });

  it("picks headings by lang", async () => {
    expect(await render(TWO, { lang: "de" })).toContain("Version & Datum & Änderung \\\\");
    expect(await render(TWO, { lang: "es" })).toContain("Versión & Fecha & Cambio \\\\");
    expect(await render(TWO, { lang: "fr" })).toContain("Version & Date & Modification \\\\");
    expect(await render(TWO, { lang: "it" })).toContain("Versione & Data & Modifica \\\\");
    expect(await render(TWO, { lang: "nl" })).toContain("Versie & Datum & Wijziging \\\\");
    expect(await render(TWO, { lang: "xx" })).toContain("Version & Date & Change \\\\");
  });

  it("uses lang-specific author heading", async () => {
    const out = await render([{ version: "1", change: "x", author: "A" }], { lang: "de" });
    expect(out).toContain("Version & Datum & Änderung & Autor \\\\");
  });

  it("lets params override single headings", async () => {
    const out = await render(TWO, { lang: "de", params: { change: "Beschreibung" } });
    expect(out).toContain("Version & Datum & Beschreibung \\\\");
    const all = await render([{ version: "1", change: "x", author: "A" }], {
      params: { version: "Rev.", date: "When", change: "What", author: "Who & co" },
    });
    expect(all).toContain(`Rev. & When & What & ${escapeTeX("Who & co")} \\\\`);
  });

  it("escapes cell text and turns newlines into spaces", async () => {
    const special = "R&D 100% a_b #1";
    const out = await render([
      { version: "1.0", change: special },
      { version: "1.1", change: "line one\nline two\n" },
    ]);
    expect(out).toContain(escapeTeX(special));
    expect(out).not.toContain("R&D");
    expect(out).toContain("line one line two");
  });

  it("renders nothing without entries", async () => {
    expect(await render(undefined)).toBe("");
    expect(await render([])).toBe("");
    expect(await render("not a list")).toBe("");
  });

  it("skips non-map entries without throwing", async () => {
    const out = await render([
      "stray",
      ["nested"],
      { version: "1.0", change: "Kept" },
      { version: [["x"]], change: { a: "b" } },
    ]);
    expect(out).toContain("1.0 &  & Kept \\\\");
    expect(out).not.toContain("stray");
    expect(out).not.toContain("nested");
    // Non-string values inside a map become empty cells.
    expect(out).toContain("\n &  &  \\\\");
    expect(await render(["only", "strings"])).toBe("");
  });

  it("selects a non-breaking or a page-breaking table by a box check", async () => {
    const out = await render(TWO);
    expect(out).toMatch(
      /^\\par\\druckChangelogCheck\\ifdruckChangelogNoBreak\n[\s\S]*\\begin\{tabularx\}\{\\linewidth\}[\s\S]*\\end\{tabularx\}[\s\S]*\n\\else\n[\s\S]*\\begin\{xltabular\}\{\\linewidth\}[\s\S]*\\end\{xltabular\}[\s\S]*\n\\fi$/,
    );
    const breaking = out.slice(out.indexOf("\\else"));
    expect(breaking).toContain("\\endfirsthead");
    expect(breaking).toContain("\\endhead");
    expect(breaking).toContain("\\endlastfoot");
    // Header appears in the first head and the repeated head.
    expect(breaking.split("Version & Date & Change \\\\").length - 1).toBe(2);
    expect(out).not.toContain("\\caption");
    // Unindented in inner contexts that keep \parindent (floats, parboxes).
    const fallback = out.slice(0, out.indexOf("\\else"));
    expect(fallback).toContain("\\noindent\\begin{tabularx}");
  });

  it("has a self-contained preamble with its own box check", async () => {
    const { loadComponent } = await import("../../src/component/loader.js");
    const def = await loadComponent(SRC, "");
    const pre = def.preamble ?? "";
    for (const pkg of ["booktabs", "tabularx", "xltabular"])
      expect(pre).toContain(`\\usepackage{${pkg}}`);
    expect(pre).toContain("\\newif\\ifdruckChangelogNoBreak");
    expect(pre).toContain("\\ifinner\\druckChangelogNoBreaktrue\\fi");
    expect(pre).toContain("\\if@inlabel\\druckChangelogNoBreaktrue\\fi");
    expect(pre).not.toContain("druckTable");
    expect(def.meta.acceptsChildren).toBe(false);
  });

  it("joins a list of plain strings in author with a comma and shows the column", async () => {
    const out = await render([{ version: "1.0", change: "x", author: ["A", "B"] }]);
    expect(out).toContain("1.0 &  & x & A, B \\\\");
    expect(out).toContain("Author");
  });
});
