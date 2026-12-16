import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readCodeFile } from "../../src/code/source.js";
import type { ComponentBlock } from "../../src/sdk/types.js";

const ROOT = path.resolve(import.meta.dirname, "../fixtures/documents/code");
const blockIn = (file: string | undefined, params: Record<string, string>): ComponentBlock =>
  ({
    name: "code",
    params,
    children: [],
    sourceLine: 3,
    ...(file !== undefined && { sourceFile: path.join(ROOT, file) }),
  }) as unknown as ComponentBlock;
const read = (params: Record<string, string>, file?: string) =>
  readCodeFile(blockIn(file, params), params, ROOT);

describe("readCodeFile", () => {
  it("reads a range relative to the directive's file, with its language", () => {
    expect(read({ src: "app.py", lines: "2-3" }, "sub/part.md")).toMatchObject({
      code: "line2\nline3",
      firstLine: 2,
      lineCount: 2,
      lang: "python",
    });
  });

  it("drops the BOM, CRLF and trailing newlines", () => {
    // Written here, not as a fixture: git (autocrlf=input) would store it with LF.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "code-crlf-"));
    fs.writeFileSync(path.join(dir, "crlf.py"), "\uFEFFa\r\nb\r\n\r\n");
    const params = { src: "crlf.py" };
    expect(readCodeFile(blockIn(undefined, params), params, dir)).toMatchObject({
      code: "a\nb",
      lineCount: 2,
    });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("reads an empty file", () => {
    expect(read({ src: "empty.py" })).toMatchObject({ code: "", lineCount: 0, firstLine: 1 });
  });

  it("warns when the name does not tell the language, unless lang is given", () => {
    expect(read({ src: "nginx.conf" })).toMatchObject({
      langWarning: "cannot tell the language of 'nginx.conf' from its name; set lang=",
    });
    const withLang = read({ src: "nginx.conf", lang: "nginx" });
    expect(withLang).toMatchObject({ lang: "nginx" });
    expect(withLang).not.toHaveProperty("langWarning");
  });

  it("reports what it cannot read", () => {
    expect(read({ src: "nope.py" })).toEqual({ error: "cannot read 'nope.py'" });
    expect(read({ src: "sub/app.py", lines: "2-99" })).toEqual({
      error: "lines: 2-99 is outside the file (it has 4 lines)",
    });
    expect(read({ src: "sub/app.py", lines: "x" })).toEqual({
      error: "lines: 'x' is not a line range (e.g. 10-40, 10- or -20)",
    });
    expect(read({})).toEqual({ error: 'code needs src="file"' });
  });
});
