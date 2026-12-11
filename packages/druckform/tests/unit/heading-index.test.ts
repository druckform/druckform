import { describe, expect, it } from "vitest";
import {
  buildHeadingIndex,
  headingText,
  slugify,
  takeExplicitId,
} from "../../src/latex/heading-index.js";
import { markdown } from "../../src/latex/md-to-latex.js";
import type { ASTNode } from "../../src/sdk/types.js";

const text = (content: string, sourceFile?: string, sourceLine = 1): ASTNode => ({
  type: "text",
  content,
  sourceLine,
  ...(sourceFile !== undefined && { sourceFile }),
});

const include = (children: ASTNode[], sourceFile = "/d/index.md"): ASTNode => ({
  type: "component",
  block: { name: "include", params: {}, children, sourceLine: 1, form: "leaf", sourceFile },
});

function inlineOf(src: string) {
  const inline = markdown.parse(src, {}).find((t) => t.type === "inline");
  if (!inline) throw new Error("no inline");
  return inline;
}

describe("slugify", () => {
  it("follows GitHub-style slugs", () => {
    expect(slugify("Mengengerüst")).toBe("mengengerüst");
    expect(slugify("The druck CLI")).toBe("the-druck-cli");
    expect(slugify("What's new? (2026)")).toBe("whats-new-2026");
    expect(slugify("a_b - c")).toBe("a_b---c");
  });
});

describe("headingText / takeExplicitId", () => {
  it("returns plain text, dropping inline directives", () => {
    expect(headingText(inlineOf("## The `druck` CLI"))).toBe("The druck CLI");
    expect(headingText(inlineOf("## Plan :badge[new]"))).toBe("Plan");
  });

  it("splits a trailing {#id}", () => {
    const a = inlineOf("## Volumes {#volumes}");
    expect(takeExplicitId(a)).toBe("volumes");
    expect(headingText(a)).toBe("Volumes");
    const b = inlineOf("## Use `x` {#use}");
    expect(takeExplicitId(b)).toBe("use");
    expect(headingText(b)).toBe("Use x");
    const c = inlineOf("## Plain");
    expect(takeExplicitId(c)).toBeUndefined();
    expect(headingText(c)).toBe("Plain");
  });
});

describe("buildHeadingIndex", () => {
  it("numbers headings and dedups slugs", () => {
    const n = text("# A\n\n## A\n\n## A", "/d/a.md");
    const idx = buildHeadingIndex([n], ["/d/a.md"]);
    expect(idx.labelsFor(n)).toEqual(["sec:1", "sec:2", "sec:3"]);
    expect(idx.resolve("/d/a.md", "#a")).toEqual({ ok: true, label: "sec:1" });
    expect(idx.resolve("/d/a.md", "#a-1")).toEqual({ ok: true, label: "sec:2" });
    expect(idx.resolve("/d/a.md", "#a-2")).toEqual({ ok: true, label: "sec:3" });
  });

  it("resolves across files and reports failures", () => {
    const b = text("# B\n\n## Detail", "/d/b.md");
    const root = text("# Intro", "/d/index.md");
    const nodes = [root, include([b])];
    const idx = buildHeadingIndex(nodes, ["/d/index.md", "/d/b.md", "/d/c.md"], "/d/index.md");
    expect(idx.resolve("/d/index.md", "b.md")).toEqual({ ok: true, label: "sec:2" });
    expect(idx.resolve("/d/index.md", "b.md#detail")).toEqual({ ok: true, label: "sec:3" });
    expect(idx.resolve("/d/b.md", "#detail")).toEqual({ ok: true, label: "sec:3" });
    expect(idx.resolve("/d/index.md", "b.md#nope")).toEqual({
      ok: false,
      reason: "unknown-anchor",
    });
    expect(idx.resolve("/d/index.md", "c.md")).toEqual({ ok: false, reason: "file-hidden" });
    expect(idx.resolve("/d/index.md", "z.md")).toEqual({ ok: false, reason: "file-not-included" });
  });

  it("resolves anchors written as heading text", () => {
    const b = text("## Open Points\n\n## Mengengerüst", "/d/b.md");
    const idx = buildHeadingIndex([b], ["/d/b.md", "/d/index.md"], "/d/b.md");
    const op = { ok: true, label: "sec:1" };
    expect(idx.resolve("/d/index.md", "b.md#Open%20Points")).toEqual(op);
    expect(idx.resolve("/d/b.md", "#Open Points")).toEqual(op);
    expect(idx.resolve("/d/b.md", "Open Points")).toEqual(op);
    expect(idx.resolve("/d/b.md", "#Mengenger%C3%BCst")).toEqual({ ok: true, label: "sec:2" });
    expect(idx.resolve("/d/b.md", "#No Such Heading")).toEqual({
      ok: false,
      reason: "unknown-anchor",
    });
  });

  it("prefers exact ids over the heading-text fallback", () => {
    const a = text("## A {#Open-Points}\n\n## Open Points", "/d/a.md");
    const idx = buildHeadingIndex([a], ["/d/a.md"]);
    expect(idx.resolve("/d/a.md", "#Open-Points")).toEqual({ ok: true, label: "sec:1" });
    expect(idx.resolve("/d/a.md", "#open-points")).toEqual({ ok: true, label: "sec:2" });
  });

  it("reports a file without headings", () => {
    const idx = buildHeadingIndex([text("just text", "/d/a.md")], ["/d/a.md"]);
    expect(idx.resolve("/d/a.md", "a.md")).toEqual({ ok: false, reason: "no-heading" });
  });

  it("continues labels for a file included twice and targets the first copy", () => {
    const one = text("# B", "/d/b.md");
    const two = text("# B", "/d/b.md");
    const idx = buildHeadingIndex(
      [include([one]), include([two])],
      ["/d/index.md", "/d/b.md"],
      "/d/index.md",
    );
    expect(idx.labelsFor(one)).toEqual(["sec:1"]);
    expect(idx.labelsFor(two)).toEqual(["sec:2"]);
    expect(idx.resolve("/d/index.md", "b.md#b")).toEqual({ ok: true, label: "sec:1" });
    expect(idx.resolve("/d/index.md", "b.md")).toEqual({ ok: true, label: "sec:1" });
  });

  it("lets explicit ids beat slugs and warns on duplicates", () => {
    const a = text("## X {#same}\n\n## Same", "/d/a.md");
    const ia = buildHeadingIndex([a], ["/d/a.md"]);
    expect(ia.resolve("/d/a.md", "#same")).toEqual({ ok: true, label: "sec:1" });
    expect(ia.resolve("/d/a.md", "#same-1")).toEqual({ ok: true, label: "sec:2" });

    const k = text("## X {#k}\n\n## Y {#k}", "/d/a.md", 5);
    const ik = buildHeadingIndex([k], ["/d/a.md"]);
    expect(ik.findings).toHaveLength(1);
    expect(ik.findings[0]?.severity).toBe("warning");
    expect(ik.findings[0]?.message).toContain("duplicate heading id 'k'");
    expect(ik.findings[0]?.file).toBe("/d/a.md");
    expect(ik.findings[0]?.line).toBe(7);
    expect(ik.resolve("/d/a.md", "#k")).toEqual({ ok: true, label: "sec:1" });
  });

  it("resolves bare ids in the current file and string input", () => {
    const n = text("# A\n\n## Detail");
    const idx = buildHeadingIndex([n], []);
    expect(idx.resolve(undefined, "#a")).toEqual({ ok: true, label: "sec:1" });
    expect(idx.resolve(undefined, "detail")).toEqual({ ok: true, label: "sec:2" });
  });

  it("does not register a duplicate explicit id, but still labels it", () => {
    const n = text("## X {#k}\n\n## Y {#k}\n\n## Z", "/d/a.md");
    const idx = buildHeadingIndex([n], ["/d/a.md"]);
    expect(idx.labelsFor(n)).toEqual(["sec:1", "sec:2", "sec:3"]);
    expect(idx.resolve("/d/a.md", "#k-1")).toEqual({ ok: false, reason: "unknown-anchor" });
    expect(idx.resolve("/d/a.md", "#z")).toEqual({ ok: true, label: "sec:3" });
  });

  it("does not let a duplicate explicit id shadow a later explicit id", () => {
    const n = text("## X {#k}\n\n## Y {#k}\n\n## Z {#k-1}", "/d/a.md");
    const idx = buildHeadingIndex([n], ["/d/a.md"]);
    expect(idx.resolve("/d/a.md", "#k-1")).toEqual({ ok: true, label: "sec:3" });
  });

  it("decodes percent-encoded targets and tolerates malformed escapes", () => {
    const a = text("# Mengengerüst", "/d/index.md");
    const b = text("# My Chapter", "/d/my chapter.md");
    const idx = buildHeadingIndex(
      [a, include([b])],
      ["/d/index.md", "/d/my chapter.md"],
      "/d/index.md",
    );
    expect(idx.resolve("/d/index.md", "#mengenger%C3%BCst")).toEqual({ ok: true, label: "sec:1" });
    expect(idx.resolve("/d/index.md", "my%20chapter.md")).toEqual({ ok: true, label: "sec:2" });
    expect(() => idx.resolve("/d/index.md", "#%E0%A4%A")).not.toThrow();
    expect(idx.resolve("/d/index.md", "#%E0%A4%A")).toEqual({
      ok: false,
      reason: "unknown-anchor",
    });
  });

  it("resolves relative paths from subfolders", () => {
    const root = text("# Intro", "/d/index.md");
    const b = text("# B", "/d/b.md");
    const x = text("# X", "/d/sub/x.md");
    const idx = buildHeadingIndex(
      [root, include([b]), include([x])],
      ["/d/index.md", "/d/b.md", "/d/sub/x.md"],
      "/d/index.md",
    );
    expect(idx.resolve("/d/sub/x.md", "../index.md#intro")).toEqual({ ok: true, label: "sec:1" });
    expect(idx.resolve("/d/sub/x.md", "./../b.md")).toEqual({ ok: true, label: "sec:2" });
    expect(idx.resolve("/d/index.md", "./b.md")).toEqual({ ok: true, label: "sec:2" });
    expect(idx.resolve("/d/index.md", "sub/x.md")).toEqual({ ok: true, label: "sec:3" });
  });

  it("lets an explicit id beat an earlier auto-slug", () => {
    const n = text("## Same\n\n## X {#same}", "/d/index.md");
    const idx = buildHeadingIndex([n], ["/d/index.md"], "/d/index.md");
    expect(idx.findings).toEqual([]);
    expect(idx.resolve("/d/index.md", "#same")).toEqual({ ok: true, label: "sec:2" });
    expect(idx.resolve("/d/index.md", "#same-1")).toEqual({ ok: true, label: "sec:1" });
  });

  it("keeps an explicit id that precedes a same-slug heading", () => {
    const n = text("## X {#same}\n\n## Same", "/d/index.md");
    const idx = buildHeadingIndex([n], ["/d/index.md"], "/d/index.md");
    expect(idx.findings).toEqual([]);
    expect(idx.resolve("/d/index.md", "#same")).toEqual({ ok: true, label: "sec:1" });
    expect(idx.resolve("/d/index.md", "#same-1")).toEqual({ ok: true, label: "sec:2" });
  });

  it("reserves explicit ids across text nodes of one file occurrence", () => {
    const a = text("## Same", "/d/index.md");
    const b = text("## X {#same}", "/d/index.md");
    const idx = buildHeadingIndex([a, b], ["/d/index.md"], "/d/index.md");
    expect(idx.resolve("/d/index.md", "#same")).toEqual({ ok: true, label: "sec:2" });
  });

  it("still warns on two explicit ids and the first wins", () => {
    const n = text("## A {#k}\n\n## B {#k}", "/d/index.md");
    const idx = buildHeadingIndex([n], ["/d/index.md"], "/d/index.md");
    expect(idx.findings).toHaveLength(1);
    expect(idx.findings[0]?.message).toBe("duplicate heading id 'k'");
    expect(idx.resolve("/d/index.md", "#k")).toEqual({ ok: true, label: "sec:1" });
  });
});
