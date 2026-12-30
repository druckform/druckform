import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { readUserKits, writeKitsBlock } from "../../src/kit/install/kit-list-file.js";
import type { KitDeclaration } from "../../src/kit/install/sources.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kitlist-")));
  file = path.join(dir, "druckform.yaml");
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
});

const kit = (name: string, range: string, alias?: string): KitDeclaration => ({
  name,
  source: { kind: "npm", range },
  spec: range,
  ...(alias ? { alias } : {}),
});
const write = (text: string) => fs.writeFileSync(file, text);
const read = () => fs.readFileSync(file, "utf8");

describe("writeKitsBlock", () => {
  test("appends a kits block and keeps comments", () => {
    write("# team settings\ntemplate: report   # default\n");
    writeKitsBlock(file, [kit("@a/b-kit", "^1.2.0")]);
    expect(read()).toBe(
      '# team settings\ntemplate: report   # default\nkits:\n  "@a/b-kit": "^1.2.0"\n',
    );
  });
  test("replaces only the kits block", () => {
    write("kits:\n  old: ^1.0.0\n# keep\nstyle: s.yaml\n");
    writeKitsBlock(file, [kit("@a/b-kit", "^1.2.0")]);
    expect(read()).toBe('kits:\n  "@a/b-kit": "^1.2.0"\n# keep\nstyle: s.yaml\n');
  });
  test("removes the block when the list is empty", () => {
    write("kits:\n  a: ^1\nstyle: s\n");
    writeKitsBlock(file, []);
    expect(read()).toBe("style: s\n");
  });
  test("a flow-style kits map is refused", () => {
    write("kits: { a: ^1 }\n");
    expect(() => writeKitsBlock(file, [kit("a", "^1.0.0")])).toThrow(/edit .* by hand/);
  });
  test("an entry with an alias is written inline", () => {
    writeKitsBlock(file, [kit("@a/b-kit", "^3.0.0", "brand")]);
    expect(read()).toBe('kits:\n  "@a/b-kit": { source: "^3.0.0", alias: "brand" }\n');
  });
  test("a quoted kits key is replaced, not appended a second time", () => {
    for (const key of ['"kits"', "'kits'"]) {
      write(`${key}:\n  old: ^1.0.0\nstyle: s.yaml\n`);
      writeKitsBlock(file, [kit("@a/b-kit", "^1.2.0")]);
      expect(read()).toBe('kits:\n  "@a/b-kit": "^1.2.0"\nstyle: s.yaml\n');
    }
  });
  test("a comment inside the block stays in the block", () => {
    write("kits:\n  a: ^1\n  # c\n  b: ^2\nx: 1\n");
    writeKitsBlock(file, [kit("z", "^1.0.0")]);
    expect(read()).toBe('kits:\n  "z": "^1.0.0"\nx: 1\n');
  });
});

describe("readUserKits", () => {
  test("is empty without a file and reads kits.yaml in the druckform home", () => {
    process.env.DRUCKFORM_HOME = dir;
    expect(readUserKits()).toEqual({ file: path.join(dir, "kits.yaml"), kits: [] });
    fs.writeFileSync(path.join(dir, "kits.yaml"), 'kits:\n  "@a/b-kit": "^1.0.0"\n');
    expect(readUserKits().kits.map((k) => k.name)).toEqual(["@a/b-kit"]);
  });
  test("rejects a 'user' reference", () => {
    process.env.DRUCKFORM_HOME = dir;
    const list = path.join(dir, "kits.yaml");
    fs.writeFileSync(list, 'kits:\n  "@acme/x-kit": user\n');
    expect(() => readUserKits()).toThrow(
      `${list}: kit '@acme/x-kit': 'user' is only allowed in a project's druckform.yaml.`,
    );
  });
});
