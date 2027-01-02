import { describe, expect, it } from "vitest";
import { mapErrors, summarizeFinding } from "../../src/latex/error-mapper.js";
import type { SourceMap } from "../../src/sdk/types.js";

describe("mapErrors", () => {
  it("extracts error line number and maps to component", () => {
    const log = "! Undefined control sequence at line 42\n";
    const sourceMap: SourceMap = new Map([[42, { componentName: "infobox", sourceLine: 12 }]]);
    const findings = mapErrors(log, sourceMap);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.component).toBe("infobox");
    expect(findings[0]?.line).toBe(12);
  });

  it("fills file relative to rootDir from the source map entry", () => {
    const log = "! Undefined control sequence at line 7\n";
    const sourceMap: SourceMap = new Map([
      [7, { componentName: "text", sourceLine: 3, sourceFile: "/r/chapters/b.md" }],
    ]);
    const findings = mapErrors(log, sourceMap, "/r");
    expect(findings[0]).toMatchObject({ file: "chapters/b.md", line: 3 });
  });

  const bMap: SourceMap = new Map([
    [42, { componentName: "text", sourceLine: 3, sourceFile: "/r/chapters/b.md" }],
  ]);

  it("maps a classic TeX error whose line number follows on an l.N line", () => {
    const log = [
      "! Undefined control sequence.",
      "<recently read> \\foo",
      "",
      "l.42 \\foo",
      "",
      "? ",
    ].join("\n");
    const findings = mapErrors(log, bMap, "/r");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      file: "chapters/b.md",
      line: 3,
      message: "Undefined LaTeX command: \\foo",
    });
  });

  it("maps a tectonic error and ignores warnings", () => {
    const log = [
      "warning: document.tex:7: Overfull \\hbox",
      "error: document.tex:42: Undefined control sequence",
      "error: halted on potentially-recoverable error as specified",
    ].join("\n");
    const findings = mapErrors(log, bMap, "/r");
    expect(findings[0]).toMatchObject({ file: "chapters/b.md", line: 3 });
    expect(findings.some((f) => /Overfull/.test(f.message))).toBe(false);
  });

  it.each([
    ["to: the line is too wide", "to: the line is too wide."],
    // TeX breaks its own copy after 79 characters. The number is not a line of document.tex.
    [
      "to: line 7 is too wide for the address field of the letter, which is 75 mm wide",
      "to: line 7 is too wide for the address field of the letter, which is 75 mm w\nide.",
    ],
  ])("reports an error once that Tectonic and TeX both print: %s", (message, copy) => {
    const map: SourceMap = new Map([
      [7, { componentName: "text", sourceLine: 3 }],
      [42, { componentName: "document" }],
    ]);
    const log = [
      `error: document.tex:42: ${message}`,
      "error: something bad happened inside XeTeX; its output follows:",
      `! ${copy}`,
      "l.42 \\errmessage{...}",
    ].join("\n");
    expect(mapErrors(log, map)).toEqual([{ severity: "error", component: "document", message }]);
  });

  it("names an undefined command that only TeX's own output shows", () => {
    const log = [
      "error: document.tex:42: Undefined control sequence",
      "error: something bad happened inside XeTeX; its output follows:",
      "! Undefined control sequence.",
      "l.42 \\foo",
    ].join("\n");
    expect(mapErrors(log, bMap).map((f) => f.message)).toContain("Undefined LaTeX command: \\foo");
  });

  it("falls back to unknown component when not in source map", () => {
    const log = "error: undefined reference at l. 99";
    const findings = mapErrors(log, new Map());
    expect(findings[0]?.component).toBe("unknown");
  });

  it("deduplicates identical findings", () => {
    const log = "! Error at line 5\n! Error at line 5\n";
    const findings = mapErrors(log, new Map());
    expect(findings.length).toBeLessThanOrEqual(1);
  });
});

describe("summarizeFinding", () => {
  it("returns a one-line summary", () => {
    const findings: import("../../src/sdk/types.js").Finding[] = [
      { severity: "error", component: "callout", message: "Missing token", line: 7 },
    ];
    expect(summarizeFinding(findings)).toBe("callout (line 7): Missing token");
  });

  it("handles empty findings", () => {
    expect(summarizeFinding([])).toBe("LaTeX compilation failed");
  });
});
