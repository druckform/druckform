import { describe, expect, it } from "vitest";
import { markdown } from "../../src/latex/md-to-latex.js";

function hrefs(src: string): unknown[] {
  return markdown
    .parse(src, {})
    .flatMap((t) => t.children ?? [])
    .filter((t) => t.type === "link_open")
    .map((t) => t.attrGet("href"));
}

describe("links written without markup", () => {
  it.each([
    ["see https://example.com/a.", "https://example.com/a"],
    ["see www.example.com.", "http://www.example.com"],
    ["see example.com.", "http://example.com"],
    ["mail foo@example.com", "mailto:foo@example.com"],
  ])("links %s", (src, href) => {
    expect(hrefs(src)).toEqual([href]);
  });
});
