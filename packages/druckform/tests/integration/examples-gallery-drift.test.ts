import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";

// docs/examples-gallery.md claims its snippets "cannot drift from what
// `druck preview-component` renders" — but the strings are hand-copied
// markdown, not generated. This test is what makes that claim true: it
// re-extracts each component's meta.example/example from the resolved
// `examples` template and diffs it against the gallery's fenced snippet
// under the matching "## <name>" heading.
const GALLERY = path.resolve(import.meta.dirname, "../../../../docs/examples-gallery.md");

// name -> gallery heading text (some headings carry a parenthetical suffix).
const HEADINGS: Record<string, string> = {
  callout: "## callout (and its aliases `note` / `tip` / `warning` / `danger` / `infobox`)",
  figure: "## figure",
  ref: "## ref",
  "list-of-figures": "## list-of-figures",
  "list-of-tables": "## list-of-tables",
  pagebreak: "## pagebreak",
  landscape: "## landscape",
  pullquote: "## pullquote",
  deflist: "## deflist",
  changelog: "## changelog",
  term: "## term",
  glossary: "## glossary",
  metadata: "## metadata",
  badge: "## badge",
  footnote: "## footnote",
  finding: "## finding",
  impact: "## impact",
  evidence: "## evidence",
  recommendation: "## recommendation",
  "findings-summary": "## findings-summary",
  "exec-summary": "## exec-summary",
  appendix: "## appendix",
};

// Components of a bundled kit aren't part of the `examples` template, so it is
// resolved with that kit to check their gallery snippet.
const KIT_FOR: Record<string, string> = {
  finding: "consulting",
  impact: "consulting",
  evidence: "consulting",
  recommendation: "consulting",
  "findings-summary": "consulting",
  "exec-summary": "consulting",
  appendix: "consulting",
};

function extractFence(markdown: string, heading: string): string {
  const headingIdx = markdown.indexOf(heading);
  if (headingIdx < 0) throw new Error(`heading not found in gallery: ${heading}`);
  const afterHeading = markdown.slice(headingIdx + heading.length);
  const fenceStart = afterHeading.indexOf("```");
  if (fenceStart < 0) throw new Error(`no fenced block after heading: ${heading}`);
  const afterFenceOpen = afterHeading.slice(fenceStart + 3);
  const firstNewline = afterFenceOpen.indexOf("\n");
  const body = afterFenceOpen.slice(firstNewline + 1);
  const fenceEnd = body.indexOf("```");
  if (fenceEnd < 0) throw new Error(`unterminated fenced block after heading: ${heading}`);
  return body.slice(0, fenceEnd);
}

describe("examples gallery: no drift from meta.example", () => {
  it.each(Object.keys(HEADINGS))(
    "%s's gallery snippet matches its resolved example",
    async (name) => {
      const markdown = fs.readFileSync(GALLERY, "utf8");
      const gallerySnippet = extractFence(markdown, HEADINGS[name] as string).trim();

      const kit = KIT_FOR[name];
      const { templates, kits } = loadCatalog({ userTemplatesDir: "" });
      const resolved = await resolveTemplate("examples", templates, {
        kits,
        use: kit ? [{ kit }] : [],
      });
      const entry = resolved.components[name];
      if (!entry)
        throw new Error(
          `component '${name}' not found in 'examples' with the kit '${kit ?? "none"}'`,
        );
      const resolvedExample = (entry.example ?? entry.def.meta.example ?? "").trim();

      expect(gallerySnippet).toBe(resolvedExample);
    },
  );
});
