import { describe, expect, it } from "vitest";
import { inputPath, renderPaths } from "../../src/commands/document-args.js";

describe("renderPaths", () => {
  it("puts the PDF next to the document and looks for images there", () => {
    expect(renderPaths({ document: "2026/offer.md" })).toEqual({
      in: "2026/offer.md",
      out: "2026/offer.pdf",
      assets: "2026",
    });
    expect(renderPaths({ document: "offer.md" })).toEqual({
      in: "offer.md",
      out: "offer.pdf",
      assets: ".",
    });
  });

  it("takes the document from --in as well", () => {
    expect(renderPaths({ in: "a/b.markdown" }).out).toBe("a/b.pdf");
  });

  it("replaces only the last extension, and adds one when there is none", () => {
    expect(renderPaths({ document: "v1.2 offer.md" }).out).toBe("v1.2 offer.pdf");
    expect(renderPaths({ document: "notes" }).out).toBe("notes.pdf");
  });

  it("keeps --out and --assets", () => {
    expect(renderPaths({ document: "a.md", out: "dist/x.pdf", assets: "img" })).toEqual({
      in: "a.md",
      out: "dist/x.pdf",
      assets: "img",
    });
  });

  it("takes an empty --out as not given", () => {
    expect(renderPaths({ document: "a.md", out: "" }).out).toBe("a.pdf");
  });

  it("refuses a repeated --in or --out", () => {
    expect(() => renderPaths({ in: ["a.md", "b.md"] })).toThrow("Give --in only once.");
    expect(() => renderPaths({ in: "a.md", out: ["", "b.pdf"] })).toThrow("Give --out only once.");
  });

  it("refuses to replace the document with its PDF", () => {
    const message = "The PDF would replace the document offer.pdf. Name another file with --out.";
    expect(() => renderPaths({ document: "offer.pdf" })).toThrow(message);
    expect(() => renderPaths({ in: "a.md", out: "./a.md" })).toThrow(
      "The PDF would replace the document a.md. Name another file with --out.",
    );
  });

  it("errors when the document is named twice or not at all", () => {
    expect(() => renderPaths({ document: "a.md", in: "a.md" })).toThrow(
      "Name the document once: either `druck render a.md` or `--in a.md`.",
    );
    expect(() => renderPaths({})).toThrow("Name the document, e.g. `druck render offer.md`.");
  });
});

describe("inputPath", () => {
  it("names lint in its messages", () => {
    expect(inputPath({ in: "a.md" }, "lint")).toBe("a.md");
    expect(() => inputPath({ document: "a.md", in: "a.md" }, "lint")).toThrow(
      "Name the document once: either `druck lint a.md` or `--in a.md`.",
    );
    expect(() => inputPath({}, "lint")).toThrow("Name the document, e.g. `druck lint offer.md`.");
  });
});
