import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { codeFindings } from "../../src/parse/code-findings.js";
import { parseDocument } from "../../src/parse/parser.js";
import { type ComponentMap, filterVisible } from "../../src/parse/visibility.js";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "code-findings-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const entry = (name: string, meta: Record<string, unknown> = {}) => ({
  def: { meta: { name, description: "", acceptsChildren: true, ...meta } },
  defaults: {},
});
const COMPONENTS = {
  code: entry("code", { codeData: true }),
  chart: entry("chart", { chartData: true }),
  internal: entry("internal"),
  callout: entry("callout"),
} as unknown as ComponentMap;

function doc(src: string, files: Record<string, string> = {}) {
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  const file = path.join(dir, "index.md");
  fs.writeFileSync(file, src);
  const d = parseDocument(file);
  const nodes = filterVisible(d.nodes, { profile: "client", includeDrafts: false }, COMPONENTS);
  return { ...d, nodes };
}
const messages = (src: string, files?: Record<string, string>) =>
  codeFindings(doc(src, files), COMPONENTS).map((f) => f.message);
const UNKNOWN = "unknown language 'klingon'; the code is printed without colours";

describe("codeFindings", () => {
  it("reports bad fence attributes with file and line", () => {
    expect(codeFindings(doc("# T\n\n```python {highlight=9}\na\n```\n"), COMPONENTS)).toEqual([
      {
        severity: "error",
        component: "code",
        message: "highlight: line 9 is outside the code (lines 1-1)",
        file: "index.md",
        line: 3,
      },
    ]);
  });

  it("warns about unknown languages in blocks and inline", () => {
    expect(messages("```klingon\na\n```\n")).toEqual([UNKNOWN]);
    expect(messages("Run `x`{.klingon}.\n")).toEqual([UNKNOWN]);
    expect(codeFindings(doc("```klingon\na\n```\n"), COMPONENTS)[0]?.severity).toBe("warning");
  });

  it("reads braces only as attributes", () => {
    expect(messages('```js title="a.js"\nx\n```\n')).toEqual([]);
    expect(messages('```js {title="a.js"}\nx\n```\n')).toEqual([
      "unknown attribute 'title' (known: highlight, numbers, start)",
    ]);
  });

  it("accepts R Markdown and Quarto chunk headers as plain blocks", () => {
    expect(messages("```{r}\nx <- 1\n```\n")).toEqual([]);
  });

  it("checks ::code files", () => {
    expect(messages('::code{src="nope.py"}\n')).toEqual(["cannot read 'nope.py'"]);
    expect(messages('::code{src="a.py" highlight="5"}\n', { "a.py": "x\n" })).toEqual([
      "highlight: line 5 is outside the code (lines 1-1)",
    ]);
    expect(messages('::code{src="a.conf"}\n', { "a.conf": "x\n" })).toEqual([
      "cannot tell the language of 'a.conf' from its name; set lang=",
    ]);
    expect(messages('::code{src="a.conf" lang=klingon}\n', { "a.conf": "x\n" })).toEqual([UNKNOWN]);
  });

  it("reads no file for a hidden ::code", () => {
    expect(messages(':::internal\n::code{src="nope.py"}\n:::\n')).toEqual([]);
  });

  it("leaves diagram and chart fences alone", () => {
    expect(messages("```mermaid {x}\ngraph TD\n```\n")).toEqual([]);
    expect(messages(":::chart{type=bar}\n```csv {x}\nA,V\na,1\n```\n:::\n")).toEqual([]);
  });

  it("checks fences inside containers, with the included file's path", () => {
    expect(messages(':::callout{title="t"}\n```klingon\nx\n```\n:::\n')).toEqual([UNKNOWN]);
    const d = doc("::include[part.md]\n", { "part.md": "\n```python {start=0}\nx\n```\n" });
    expect(codeFindings(d, COMPONENTS)).toMatchObject([
      { message: "start must be a whole number of 1 or more", file: "part.md", line: 2 },
    ]);
  });
});
