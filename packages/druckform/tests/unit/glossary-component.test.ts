import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildGlossaryView } from "../../src/latex/glossary-view.js";
import { glossaryKey } from "../../src/parse/glossary-usage.js";
import type { GlossaryView } from "../../src/sdk/types.js";
import { renderComponent } from "../helpers/render-component.js";

const GLOSSARY = path.resolve(import.meta.dirname, "../../templates/base/components/glossary.ts");

function view(): GlossaryView {
  return buildGlossaryView({
    definitions: new Map([
      ["API", { definition: "Interface.", file: "g.yaml" }],
      ["R&D", { definition: "Research & development.", file: "g.yaml" }],
    ]),
    uses: [
      { key: "API", plain: false, line: 1 },
      { key: "R&D", plain: true, line: 2 },
    ],
    hasGlossary: true,
    keyOf: glossaryKey,
  });
}

const run = (glossary: GlossaryView, params: Record<string, unknown> = {}) =>
  renderComponent(GLOSSARY, params, { ctx: { glossary } });

describe("glossary component", () => {
  it("renders nothing without entries", async () => {
    const g = buildGlossaryView({
      definitions: new Map(),
      uses: [],
      hasGlossary: true,
      keyOf: glossaryKey,
    });
    expect(await run(g)).toBe("");
  });

  it("anchors entries in the first instance only", async () => {
    const g = view();
    const first = await run(g);
    expect(first).toContain("\\item[\\hypertarget{druckgls:0}{API}] Interface.");
    expect(first).toContain("\\item[\\hypertarget{druckgls:1}{R\\&D}]");
    const second = await run(g);
    expect(second).toContain("\\item[API] Interface.");
    expect(second).not.toContain("\\hypertarget");
  });

  it("adds guarded page references only for entries with a use label", async () => {
    const out = await run(view(), { pages: "true" });
    expect(out).toContain(
      "Interface.\\ifcsname r@druckglsuse:0\\endcsname, \\druckPageRefText~\\pageref{druckglsuse:0}\\fi",
    );
    expect(out.match(/\\pageref/g)).toHaveLength(1);
    expect(await run(view())).not.toContain("\\pageref");
  });

  it("escapes definitions", async () => {
    expect(await run(view())).toContain("Research \\& development.");
  });
});
