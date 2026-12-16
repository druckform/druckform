import { describe, expect, it } from "vitest";
import { highlightBlock, highlightInline, stripCodeMarkup } from "../../src/code/highlight.js";

const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");

describe("highlightBlock", () => {
  it.each(["python", "bash", "json", "latex", undefined])(
    "prints every character as written (%s)",
    (lang) => {
      const src = `${ASCII}\n  "{" \\\n\tend ü ß €\n`;
      expect(stripCodeMarkup(highlightBlock(src, lang))).toBe(src);
    },
  );

  it("marks tokens with their colour group", () => {
    expect(highlightBlock("def f(): pass", "python")).toContain("\\druckCode{Keyword}{def}");
    expect(highlightBlock("# note", "python")).toContain("\\druckCode{Comment}{# note}");
    expect(highlightBlock('x = "a{b}"', "python")).toContain(
      '\\druckCode{String}{"a\\druckCodeLB{}b\\druckCodeRB{}"}',
    );
  });

  it("colours added and removed diff lines", () => {
    expect(highlightBlock("+add\n-del", "diff")).toContain("\\druckCode{Added}{+add}");
    expect(highlightBlock("+add\n-del", "diff")).toContain("\\druckCode{Removed}{-del}");
  });

  it("closes a token at each line end, so every line balances its braces", () => {
    const multi = highlightBlock('"""a\nb"""', "python");
    for (const line of multi.split("\n")) {
      expect((line.match(/\{/g) ?? []).length).toBe((line.match(/\}/g) ?? []).length);
    }
  });

  it("escapes plain code", () => {
    expect(highlightBlock("plain {x}", undefined)).toBe("plain \\druckCodeLB{}x\\druckCodeRB{}");
  });
});

describe("highlightInline", () => {
  it("escapes for running text", () => {
    expect(highlightInline("echo $HOME", "bash")).toContain("\\$");
    expect(highlightInline("a_b", undefined)).toBe("a\\_b");
    expect(highlightInline("import os", "python")).toContain("\\druckCode{Keyword}{import}");
  });
});
