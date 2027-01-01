import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkPlaceholders, isPublishing } from "../scripts/check-placeholders.ts";

function site(legal: string, docs = ""): string {
  const dist = mkdtempSync(join(tmpdir(), "placeholders-"));
  for (const [path, html] of [
    ["legal", legal],
    ["docs/write/text", docs],
  ] as const) {
    mkdirSync(join(dist, path), { recursive: true });
    writeFileSync(join(dist, path, "index.html"), html);
  }
  return dist;
}

describe("isPublishing", () => {
  it.each(["true", "1", "yes", "TRUE"])("is on for %s", (value) => {
    expect(isPublishing(value)).toBe(true);
  });

  it.each([undefined, "", "false", "0"])("is off for %s", (value) => {
    expect(isPublishing(value)).toBe(false);
  });
});

describe("checkPlaceholders", () => {
  it("names the page and every placeholder", () => {
    const dist = site(
      "<p>[name]<br>[c/o company,\n  <b>street</b>, city]</p><p>Email: [email]</p>",
    );
    expect(checkPlaceholders(dist, true)).toEqual([
      "/legal/: [name] is still a placeholder",
      "/legal/: [c/o company, street, city] is still a placeholder",
      "/legal/: [email] is still a placeholder",
    ]);
  });

  it("allows placeholders when the site isn't published", () => {
    expect(checkPlaceholders(site("<p>[name]</p>"), false)).toEqual([]);
  });

  it("passes when the details are filled in", () => {
    const html = '<script>const a = b[0];</script><style>a[href] {}</style><p data-x="[y]">Ada</p>';
    expect(checkPlaceholders(site(html), true)).toEqual([]);
  });

  it("ignores square brackets on other pages", () => {
    const dist = site("<p>Ada</p>", "<p>Write <code>[text](url)</code>.</p>");
    expect(checkPlaceholders(dist, true)).toEqual([]);
  });

  it("fails when the legal page is missing", () => {
    const dist = mkdtempSync(join(tmpdir(), "placeholders-"));
    expect(checkPlaceholders(dist, true)).toEqual(["/legal/: the page is missing"]);
  });
});
