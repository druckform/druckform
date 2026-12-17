import { describe, expect, it } from "vitest";
import { mergeStyle } from "../../src/style/merge.js";
import { checkTokenCoverage, extractRequiredTokens } from "../../src/style/tokens.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const { templates, kits } = loadCatalog({ userTemplatesDir: "" });
const NO_KIT: string[] = [];
const CASES = [
  ...["base", "report", "examples", "consulting"].map((name) => ({ name, use: NO_KIT })),
  // Every bundled kit brings defaults for its own tokens.
  ...["base", "report"].flatMap((name) => [...kits.keys()].map((kit) => ({ name, use: [kit] }))),
];

it("covers the bundled kits", () => {
  expect([...kits.keys()]).toContain("@druckform/consulting-kit");
});

// A bundled template must be usable with no external style at all. Otherwise the
// author has to divine which colours their chosen template needs — which is how
// `report` came to fail on any style that did not happen to define `warning`.
describe.each(CASES)(
  "bundled template '$name' with the kits $use satisfies its own required tokens",
  ({ name, use }) => {
    it("renders with no external style", async () => {
      const resolved = await resolveTemplate(name, templates, {
        kits,
        use: use.map((kit) => ({ kit })),
      });
      const style = mergeStyle(resolved.style, undefined);
      const findings = checkTokenCoverage(extractRequiredTokens(resolved), resolved, style);
      expect(findings).toEqual([]);
    });
  },
);
