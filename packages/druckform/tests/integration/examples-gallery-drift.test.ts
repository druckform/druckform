import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";

// The examples in docs/reference/components.md are copied by hand. This test compares each
// with the example of the resolved component in the `examples` template: the first code
// block under the heading has to be the same.
const REFERENCE = path.resolve(import.meta.dirname, "../../../../docs/reference/components.md");

const COMPONENTS = [
  "callout",
  "figure",
  "ref",
  "list-of-figures",
  "list-of-tables",
  "pagebreak",
  "landscape",
  "pullquote",
  "deflist",
  "changelog",
  "term",
  "glossary",
  "metadata",
  "badge",
  "footnote",
];

function extractFence(markdown: string, heading: string): string {
  const headingIdx = markdown.indexOf(heading);
  if (headingIdx < 0) throw new Error(`heading not found in the reference: ${heading}`);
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

describe("component reference: no drift from meta.example", () => {
  it.each(COMPONENTS)(
    "%s's example in the reference matches its resolved example",
    async (name) => {
      const markdown = fs.readFileSync(REFERENCE, "utf8");
      const documented = extractFence(markdown, `\n### ${name}\n`).trim();

      const { templates } = loadCatalog();
      const resolved = await resolveTemplate("examples", templates);
      const entry = resolved.components[name];
      if (!entry) throw new Error(`component '${name}' not found in 'examples'`);
      const resolvedExample = (entry.example ?? entry.def.meta.example ?? "").trim();

      expect(documented).toBe(resolvedExample);
    },
  );
});
