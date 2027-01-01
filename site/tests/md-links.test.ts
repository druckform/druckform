import { describe, expect, it } from "vitest";
import { toPageUrl } from "../src/lib/md-links.ts";

const at = (href: string) => toPageUrl(href, "/r/docs/write/tables.md", "/r/docs");

describe("toPageUrl", () => {
  it("turns a relative .md link into a page URL", () => {
    expect(at("charts.md")).toBe("/docs/write/charts/");
    expect(at("../kits/use.md#prefixes")).toBe("/docs/kits/use/#prefixes");
  });

  it("leaves external links, anchors and absolute paths unchanged", () => {
    expect(at("https://example.com/a.md")).toBe("https://example.com/a.md");
    expect(at("#long-tables")).toBe("#long-tables");
    expect(at("/samples/letter/")).toBe("/samples/letter/");
  });

  it("leaves relative links that are not Markdown pages unchanged", () => {
    expect(at("figure.png")).toBe("figure.png");
  });

  it("refuses a target outside the published folders", () => {
    expect(() => at("../superpowers/x.md")).toThrow(
      "/r/docs/write/tables.md: link to ../superpowers/x.md leaves the published docs",
    );
    expect(() => at("../../outside.md")).toThrow("leaves the published docs");
    expect(() => at("../migrating-to-directive-syntax.md")).toThrow("leaves the published docs");
  });
});
