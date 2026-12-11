import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseDocument } from "../../src/parse/parser.js";
import { tableFindings } from "../../src/parse/table-findings.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type { Finding } from "../../src/sdk/types.js";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "table-findings-"));
  fs.mkdirSync(path.join(dir, "sub"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

async function check(
  files: Record<string, string>,
  profile: "client" | "internal" = "client",
): Promise<Finding[]> {
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), body);
  }
  const doc = await parseDocument(path.join(dir, "index.md"));
  const nodes = filterVisible(doc.nodes, { profile, includeDrafts: false });
  return tableFindings({ ...doc, nodes });
}

const short = (f: Finding[]) => f.map((x) => [x.severity, x.component, x.message, x.file, x.line]);
const T = "| A | B |\n|---|---|\n| 1 | 2 |\n";

describe("tableFindings", () => {
  it("reports a widths mismatch at the attribute line", async () => {
    const found = await check({ "index.md": `# H\n\n${T}\n{widths="1,2,3"}\n` });
    expect(short(found)).toEqual([
      ["error", "table", "widths has 3 values but the table has 2 columns", "index.md", 7],
    ]);
  });

  it("reports in an included file with that file's line", async () => {
    const found = await check({
      "index.md": "# H\n\n::include[sub/b.md]\n",
      "sub/b.md": `Intro\n\n${T}\n{widths="1,2,3"}\n`,
    });
    expect(short(found)).toEqual([
      ["error", "table", "widths has 3 values but the table has 2 columns", "sub/b.md", 7],
    ]);
  });

  it("reports inside a visible container with the real file line", async () => {
    const found = await check({
      "index.md": `# H\n\n:::callout\n${T}\n{widths="1,2,3"}\n:::\n`,
    });
    expect(short(found)).toEqual([
      ["error", "table", "widths has 3 values but the table has 2 columns", "index.md", 8],
    ]);
  });

  it("warns for an id without caption and for unknown attributes", async () => {
    const found = await check({ "index.md": `# H\n\n${T}\n{#t}\n\n${T}\n{foo=1}\n` });
    expect(found.map((f) => [f.severity, f.line])).toEqual([
      ["warning", 7],
      ["warning", 13],
    ]);
  });

  it("resolves table refs across files and warns on unresolved ones", async () => {
    const found = await check({
      "index.md": "# H\n\n::include[sub/b.md]\n\nSee :ref[t]{kind=tab} and :ref[zz]{kind=tab}.\n",
      "sub/b.md": `${T}\n{id=t caption="Cap"}\n`,
    });
    expect(short(found)).toEqual([
      ["warning", "ref", "unresolved table reference: zz", "index.md", 5],
    ]);
  });

  it("compares sanitised ids, as the LaTeX labels do", async () => {
    const found = await check({
      "index.md": `# H\n\n${T}\n{#a_b caption="Cap"}\n\nSee :ref[a-b]{kind=tab}.\n`,
    });
    expect(found).toEqual([]);
  });

  it("trims the ref target", async () => {
    const found = await check({
      "index.md": `# H\n\n${T}\n{#t caption="Cap"}\n\nSee :ref[ t ]{kind=tab}.\n`,
    });
    expect(found).toEqual([]);
  });

  it("does not resolve a ref to a table hidden in the profile", async () => {
    const body = `# H\n\n:::internal\n${T}\n{id=h caption="Cap"}\n:::\n\n:ref[h]{kind=tab}\n`;
    expect((await check({ "index.md": body }, "client")).map((f) => f.message)).toEqual([
      "unresolved table reference: h",
    ]);
    expect(await check({ "index.md": body }, "internal")).toEqual([]);
  });

  it("ignores refs of other kinds", async () => {
    expect(await check({ "index.md": "# H\n\n:ref[zz]{kind=section}\n" })).toEqual([]);
  });
});
