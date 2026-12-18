import { describe, expect, it } from "vitest";
import { checkVersions } from "../../src/kit/versions.js";

describe("checkVersions", () => {
  it.each([
    ["0.8.1", ["0.8"], "ok"],
    ["0.8.1", ["0.7"], "error"],
    ["1.2.0", ["1.1"], "warning"],
    ["1.2.0", ["2.0"], "error"],
    ["0.8.0", undefined, "error"],
  ] as const)("druckform %s with %j is %s", (df, versions, level) => {
    const r = checkVersions("k", versions ? [...versions] : undefined, df);
    expect(r.level).toBe(level);
    if (level !== "ok") expect(r.message).toContain("Kit 'k'");
  });

  it("explains a missing list", () => {
    expect(checkVersions("k", undefined, "0.8.0").message).toContain(
      "does not say which druckform",
    );
  });

  it("words the messages", () => {
    expect(checkVersions("k", ["0.7"], "0.8.1").message).toBe(
      "Kit 'k' supports druckform 0.7, not 0.8. Use a kit version made for druckform 0.8.",
    );
    expect(checkVersions("k", ["1.1"], "1.2.0").message).toBe(
      "Kit 'k' lists druckform 1.1 but not 1.2; it may still work.",
    );
  });
});
