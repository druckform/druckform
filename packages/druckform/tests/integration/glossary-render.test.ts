import path from "node:path";
import { describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseDocument } from "../../src/parse/parser.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type { StyleConfig, Visibility } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const INDEX = path.resolve(import.meta.dirname, "../fixtures/documents/glossary/index.md");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };

async function compose(profile: Visibility["profile"]): Promise<string> {
  const template = await resolveTemplate("base", loadAllTemplates(BUNDLED));
  const doc = parseDocument(INDEX);
  const v: Visibility = { profile, includeDrafts: false };
  const filtered = { ...doc, nodes: filterVisible(doc.nodes, v) };
  return composeDocument(filtered, template, style, new Map(), "/a", undefined, v).tex;
}

describe("glossary fixture", () => {
  for (const profile of ["client", "internal"] as const) {
    describe(`profile ${profile}`, () => {
      it("puts the glossary before the first use and lists every used term", async () => {
        const tex = await compose(profile);
        const g = tex.indexOf("\\begin{description}");
        expect(g).toBeGreaterThan(-1);
        expect(g).toBeLessThan(tex.indexOf("\\druckTermFirst{"));
        const block = tex.slice(g, tex.indexOf("\\end{description}", g));
        for (const k of ["API", "SLA", "Webhook", "Durchsatz", "R\\&D", "Änderungsantrag"]) {
          expect(block).toContain(`{${k}}]`);
        }
      });

      it("omits the defined-but-unused headword", async () => {
        expect(await compose(profile)).not.toContain("Zeitplan");
      });

      it("uses the overriding definition", async () => {
        const tex = await compose(profile);
        expect(tex).toContain("Vereinbarung über die zugesagte Dienstgüte");
        expect(tex).not.toContain("Gemeinsame Fassung");
      });

      it("sorts by German collation", async () => {
        const tex = await compose(profile);
        const order = [
          ...tex.matchAll(/\\hypertarget\{druckgls:(\d+)\}\{([^}]*(?:\}[^\]])?[^}]*)\}\]/g),
        ];
        const keys = order.map((m) => m[2]);
        expect(keys.length).toBeGreaterThanOrEqual(6);
        const expected = [...keys].sort(new Intl.Collator("de").compare);
        expect(keys).toEqual(expected);
        expect(keys.indexOf("Änderungsantrag")).toBeLessThan(keys.indexOf("API"));
      });

      it("gives the heading-only term no page reference", async () => {
        const tex = await compose(profile);
        const m = tex.match(/\\hypertarget\{druckgls:(\d+)\}\{Webhook\}\][^\n]*/);
        expect(m).not.toBeNull();
        expect(m?.[0]).not.toContain("\\pageref");
      });

      it("labels every page-referenced first use", async () => {
        const tex = await compose(profile);
        const refs = [...tex.matchAll(/\\pageref\{(druckglsuse:\d+)\}/g)].map((m) => m[1]);
        expect(refs.length).toBeGreaterThan(0);
        for (const r of refs) expect(tex).toContain(`\\label{${r}}`);
      });
    });
  }

  it("keeps the internal-only term out of the client output and in the internal one", async () => {
    const client = await compose("client");
    const internal = await compose("internal");
    expect(client).not.toContain("Interner Vermerk");
    expect(internal).toContain("Interner Vermerk");
  });
});
