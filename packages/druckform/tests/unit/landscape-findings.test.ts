import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { landscapeFindings } from "../../src/parse/landscape-findings.js";
import { parseDocument } from "../../src/parse/parser.js";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "landscape-findings-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

async function check(src: string, files: Record<string, string> = {}) {
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  const file = path.join(dir, "index.md");
  fs.writeFileSync(file, src);
  return landscapeFindings(await parseDocument(file));
}

describe("landscapeFindings", () => {
  it("top-level landscape has no findings", async () => {
    expect(await check(":::landscape\na\n:::\n")).toEqual([]);
  });

  it("landscape inside callout is an error naming callout and the landscape line", async () => {
    const f = await check(':::callout{title="x"}\n:::landscape\na\n:::\n:::\n');
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ severity: "error", component: "landscape", line: 2 });
    expect(f[0]?.message).toContain("'callout'");
    expect(f[0]?.message).toBe(
      "landscape must be at the top level of the document (it is inside 'callout'); move it to the top level",
    );
  });

  it("landscape inside landscape is an error", async () => {
    const f = await check(":::landscape\n:::landscape\na\n:::\n:::\n");
    expect(f).toHaveLength(1);
    expect(f[0]?.message).toContain("'landscape'");
  });

  it("landscape inside internal at top level has no findings", async () => {
    expect(await check(":::internal\n:::landscape\na\n:::\n:::\n")).toEqual([]);
  });

  it("landscape inside internal inside callout names callout", async () => {
    const f = await check(':::callout{title="x"}\n:::internal\n:::landscape\na\n:::\n:::\n:::\n');
    expect(f).toHaveLength(1);
    expect(f[0]?.message).toContain("'callout'");
  });

  it("top-level landscape in an included file has no findings", async () => {
    const f = await check("![[part]]\n", { "part.md": ":::landscape\na\n:::\n" });
    expect(f).toEqual([]);
  });

  it("landscape inside callout in an included file names callout and the included file", async () => {
    const f = await check("![[nested]]\n", {
      "nested.md": ':::callout{title="x"}\n:::landscape\na\n:::\n:::\n',
    });
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ file: "nested.md", line: 2 });
    expect(f[0]?.message).toContain("'callout'");
  });
});
