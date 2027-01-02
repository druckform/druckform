import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mapErrors } from "../../src/latex/error-mapper.js";
import type { SourceMap } from "../../src/sdk/types.js";

/** What Tectonic printed and the error in TeX's document.log, for both supported versions. */
const LOGS = path.resolve(import.meta.dirname, "../fixtures/tectonic-logs");
const VERSIONS = fs.readdirSync(LOGS);
const read = (version: string, name: string, kind: "output" | "document-log") =>
  fs.readFileSync(path.join(LOGS, version, `${name}.${kind}.txt`), "utf8");

const LAYOUT = { componentName: "document" };
const A = "a".repeat(80);

it("has logs of the local version and the one in the Docker image", () => {
  expect(VERSIONS).toEqual(["0.15.0", "0.17.0"]);
});

describe.each(VERSIONS)("errors of Tectonic %s", (version) => {
  describe.each([
    ["unclosed-environment", 6, 10, "\\end{document}"],
    ["mismatched-environment", 4, 8, "\\end{center}"],
  ])("%s", (name, begin, end, closedBy) => {
    const message = `LaTeX Error: \\begin{itemize} on input line ${begin} ended by ${closedBy}.`;
    const map = (sourceMap: SourceMap) =>
      mapErrors(
        read(version, name, "output"),
        sourceMap,
        "/r",
        read(version, name, "document-log"),
      );

    it("is reported once, where the environment begins", () => {
      const sourceMap: SourceMap = new Map([
        [begin, { componentName: "raw", sourceLine: 12, sourceFile: "/r/part/a.md" }],
        [end, LAYOUT],
      ]);
      expect(map(sourceMap)).toEqual([
        { severity: "error", component: "raw", message, line: 12, file: "part/a.md" },
      ]);
    });

    it("is reported as 'document' when the layout begins it", () => {
      const sourceMap: SourceMap = new Map([
        [begin, LAYOUT],
        [end, { componentName: "text", sourceLine: 3 }],
      ]);
      expect(map(sourceMap)).toEqual([{ severity: "error", component: "document", message }]);
    });
  });

  it.each([
    ["a component", { componentName: "note", sourceLine: 3 }],
    ["the layout", LAYOUT],
  ])("reports a stray end in a raw block there when %s begins the environment", (_, begin) => {
    const name = "mismatched-environment";
    const sourceMap: SourceMap = new Map([
      [4, begin],
      [8, { componentName: "raw", sourceLine: 6 }],
    ]);
    const findings = mapErrors(
      read(version, name, "output"),
      sourceMap,
      undefined,
      read(version, name, "document-log"),
    );
    expect(findings).toMatchObject([{ component: "raw", line: 6 }]);
    expect(findings).toHaveLength(1);
  });

  it.each([
    [
      "umlauts",
      'für: Die Zeile "Größe ändern in der Königsstraße" ist zu breit für das Feld, please',
    ],
    ["three-lines", `für: ${Array.from({ length: 44 }, (_, i) => `${i + 1}ü `).join("")}ende`],
    // TeX breaks its lines after 79 characters. Here the message fills one exactly ...
    ["ends-at-79", `ü${A.slice(0, 75)}`],
    // ... and here only its full stop is on the next line.
    ["full-stop-on-next-line", `ü${A.slice(0, 76)}`],
    ["emoji", `x😀€ß ${A.slice(0, 73)} é😀😀 ende`],
  ])("prints the text as written, once: %s", (name, message) => {
    const findings = mapErrors(
      read(version, name, "output"),
      new Map([[4, LAYOUT]]),
      undefined,
      read(version, name, "document-log"),
    );
    expect(findings).toEqual([{ severity: "error", component: "document", message }]);
  });

  it("keeps Tectonic's text when TeX's log has another error", () => {
    const [finding, ...more] = mapErrors(
      read("0.15.0", "umlauts", "output"),
      new Map([[4, LAYOUT]]),
      undefined,
      read(version, "emoji", "document-log"),
    );
    expect(finding?.message).toMatch(/^f\uFFFD\uFFFDr: Die Zeile .* please$/);
    expect(more).toEqual([]);
  });
});

describe("without document.log", () => {
  const map = (version: string) =>
    mapErrors(read(version, "umlauts", "output"), new Map([[4, LAYOUT]])).map((f) => f.message);

  it("takes the text from the copy that Tectonic 0.17 prints", () => {
    expect(map("0.17.0")).toEqual([
      'für: Die Zeile "Größe ändern in der Königsstraße" ist zu breit für das Feld, please',
    ]);
  });

  it("reports the damaged text once with Tectonic 0.15", () => {
    expect(map("0.15.0")).toEqual([expect.stringMatching(/^f\uFFFD\uFFFDr: .* please$/)]);
  });
});

it("prints a replacement character that is part of the message as written, once", () => {
  const message = "für: A\uFFFDB";
  const log = [
    "error: document.tex:4: f\uFFFD\uFFFDr: A\uFFFD\uFFFD\uFFFDB",
    `! ${message}.`,
    "l.4 \\errmessage{...}",
  ].join("\n");
  const expected = [{ severity: "error", component: "document", message }];
  const map: SourceMap = new Map([[4, LAYOUT]]);
  expect(mapErrors(log, map, undefined, `! ${message}.\nl.4 x\n`)).toEqual(expected);
  expect(mapErrors(log, map)).toEqual(expected);
});
