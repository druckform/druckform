import os from "node:os";
import { beforeAll, describe, expect, it } from "vitest";
import { mergeStyle } from "../../src/style/merge.js";
import { checkTokenCoverage, extractRequiredTokens } from "../../src/style/tokens.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { addConsultingKit, RUNS_KIT_CODE } from "../helpers/consulting-kit.js";

const CONSULTING = "@druckform/consulting-kit";
const CASES = [
  ...["base", "report", "examples"].map((name) => ({ name, use: [] as string[] })),
  // The consulting kit brings defaults for its own tokens.
  ...["base", "report"].map((name) => ({ name, use: [CONSULTING] })),
];

// Added for this user; the catalog below has no project, so it reads that list.
beforeAll(async () => {
  await addConsultingKit({ global: true, cwd: os.tmpdir() });
});

// A bundled template must be usable with no external style at all. Otherwise the
// author has to divine which colours their chosen template needs — which is how
// `report` came to fail on any style that did not happen to define `warning`.
describe.each(CASES)(
  "bundled template '$name' with the kits $use satisfies its own required tokens",
  ({ name, use }) => {
    // The consulting kit's code runs only on Node 26 or later.
    it.runIf(use.length === 0 || RUNS_KIT_CODE)("renders with no external style", async () => {
      const { templates, kits } = loadCatalog();
      expect([...kits.keys()]).toEqual([CONSULTING]);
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
