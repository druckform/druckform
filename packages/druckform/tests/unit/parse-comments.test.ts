import { describe, expect, it } from "vitest";
import { stripHtmlComments } from "../../src/parse/comments.js";

describe("stripHtmlComments", () => {
  it("removes an inline comment", () => {
    expect(stripHtmlComments("a <!-- x --> b")).toMatchObject({ text: "a  b", lineMap: [1] });
  });

  it("blanks a whole-line comment, keeping the line count", () => {
    expect(stripHtmlComments("p\n<!-- c -->\nq")).toMatchObject({
      text: "p\n\nq",
      lineMap: [1, 2, 3],
    });
  });

  it("blanks a multi-line whole-line comment", () => {
    expect(stripHtmlComments("p\n<!--\nmulti\n-->\nq")).toMatchObject({
      text: "p\n\n\n\nq",
      lineMap: [1, 2, 3, 4, 5],
    });
  });

  it("joins lines when a comment shares a line with text", () => {
    expect(stripHtmlComments("foo <!--\nnote\n--> bar\nbaz")).toMatchObject({
      text: "foo  bar\nbaz",
      lineMap: [1, 4],
    });
  });

  it("keeps comments inside fenced code", () => {
    const src = "```\n<!-- keep -->\n```";
    expect(stripHtmlComments(src).text).toBe(src);
  });

  it("keeps comments inside inline code", () => {
    const src = "`<!-- keep -->`";
    expect(stripHtmlComments(src).text).toBe(src);
  });

  it("keeps comments inside raw bodies", () => {
    const src = ":::raw{format=latex}\n<!-- keep -->\n:::";
    expect(stripHtmlComments(src).text).toBe(src);
  });

  it("leaves an unterminated comment as text", () => {
    expect(stripHtmlComments("a <!-- b")).toMatchObject({
      text: "a <!-- b",
      lineMap: [1],
      unterminated: [1],
    });
  });
});
