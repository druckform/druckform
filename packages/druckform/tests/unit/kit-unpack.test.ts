import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { linkStaysInside, UnpackError, unpackKit } from "../../src/kit/install/unpack.js";
import { type RawEntry, rawTar, writeRawTgz } from "../helpers/raw-tar.js";

let dir: string;
let tgz: string;
let target: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "unpack-"));
  tgz = path.join(dir, "kit.tgz");
  target = path.join(dir, "out");
  fs.mkdirSync(target);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const BASE: RawEntry[] = [
  { path: "package/", type: "5" },
  { path: "package/package.json", body: '{"name":"k"}' },
];

function unpack(entries: RawEntry[], npmLayout = true): void {
  writeRawTgz(tgz, entries);
  unpackKit(tgz, target, { npmLayout });
}

function rejects(entries: RawEntry[], message: RegExp, npmLayout = true): void {
  let thrown: unknown;
  try {
    unpack(entries, npmLayout);
  } catch (err) {
    thrown = err;
  }
  expect(thrown).toBeInstanceOf(UnpackError);
  expect((thrown as Error).message).toMatch(message);
  expect(fs.readdirSync(target)).toEqual([]);
}

describe("unpackKit", () => {
  it("unpacks an npm tarball without the package/ prefix", () => {
    unpack([...BASE, { path: "package/lib/", type: "5" }, { path: "package/lib/a.js", body: "x" }]);
    expect(fs.readFileSync(path.join(target, "package.json"), "utf8")).toBe('{"name":"k"}');
    expect(fs.readFileSync(path.join(target, "lib/a.js"), "utf8")).toBe("x");
  });

  it("unpacks an archive without the npm layout as it is", () => {
    unpack([{ path: "package.json", body: "{}" }], false);
    expect(fs.existsSync(path.join(target, "package.json"))).toBe(true);
  });

  it("rejects a symlink pointing outside", () => {
    rejects([...BASE, { path: "package/x", type: "2", linkpath: "../../etc" }], /x/);
  });

  it("rejects an absolute symlink target", () => {
    rejects([...BASE, { path: "package/x", type: "2", linkpath: "/etc/passwd" }], /package\/x/);
  });

  it("rejects a symlink that climbs out through another link", () => {
    rejects(
      [
        ...BASE,
        { path: "package/d", type: "2", linkpath: "." },
        { path: "package/e", type: "2", linkpath: "d/../.." },
      ],
      /package\/e/,
    );
  });

  it("keeps a symlink inside the kit", () => {
    unpack([
      ...BASE,
      { path: "package/lib/", type: "5" },
      { path: "package/lib/a/", type: "5" },
      { path: "package/lib/a/index.js", body: "a" },
      { path: "package/node_modules/", type: "5" },
      { path: "package/node_modules/a", type: "2", linkpath: "../lib/a" },
    ]);
    const link = path.join(target, "node_modules/a");
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(link, "index.js"), "utf8")).toBe("a");
  });

  it("rejects an entry below a symlink", () => {
    rejects(
      [
        ...BASE,
        { path: "package/lib/", type: "5" },
        { path: "package/l", type: "2", linkpath: "lib" },
        { path: "package/l/x.js", body: "x" },
      ],
      /package\/l\/x\.js/,
    );
  });

  it("rejects an entry behind a symlink that differs only in case", () => {
    rejects(
      [
        ...BASE,
        { path: "package/lib/", type: "5" },
        { path: "package/L", type: "2", linkpath: "lib" },
        { path: "package/l/x.js", body: "x" },
      ],
      /package\/l\/x\.js/,
    );
  });

  it("rejects an entry behind a symlink that differs only in Unicode normalization", () => {
    rejects(
      [
        ...BASE,
        { path: "package/lib/", type: "5" },
        { path: "package/\u00e9", type: "2", linkpath: "lib" },
        { path: "package/e\u0301/x.js", body: "x" },
      ],
      /x\.js/,
    );
  });

  it("rejects two entries that differ only in case", () => {
    rejects(
      [...BASE, { path: "package/a.js", body: "1" }, { path: "package/A.js", body: "2" }],
      /package\/A\.js/,
    );
  });

  it("rejects a path with a control character", () => {
    rejects([...BASE, { path: "package/a\nb", body: "1" }], /character/);
  });

  it("turns a failure while writing into an UnpackError and empties the target", () => {
    fs.mkdirSync(path.join(target, "lib"));
    fs.chmodSync(path.join(target, "lib"), 0o555);
    writeRawTgz(tgz, [
      ...BASE,
      { path: "package/lib/", type: "5" },
      { path: "package/lib/a.js", body: "x" },
    ]);
    expect(() => unpackKit(tgz, target, { npmLayout: true })).toThrow(UnpackError);
    expect(fs.readdirSync(target)).toEqual([]);
  });

  it("rejects an entry that appears twice", () => {
    rejects(
      [...BASE, { path: "package/a.js", body: "1" }, { path: "package/a.js", body: "2" }],
      /package\/a\.js/,
    );
  });

  it("skips node_modules/.bin", () => {
    unpack([
      ...BASE,
      { path: "package/node_modules/", type: "5" },
      { path: "package/node_modules/.bin/", type: "5" },
      { path: "package/node_modules/.bin/tool", type: "2", linkpath: "../../../../usr/bin/env" },
      { path: "package/node_modules/x/", type: "5" },
      { path: "package/node_modules/x/node_modules/.bin/t", body: "#!/bin/sh" },
    ]);
    expect(fs.existsSync(path.join(target, "node_modules"))).toBe(true);
    expect(fs.existsSync(path.join(target, "node_modules/.bin"))).toBe(false);
    expect(fs.existsSync(path.join(target, "node_modules/x/node_modules/.bin"))).toBe(false);
  });

  it("rejects a hard link", () => {
    rejects(
      [
        ...BASE,
        { path: "package/a.js", body: "x" },
        { path: "package/h", type: "1", linkpath: "package/a.js" },
      ],
      /package\/h/,
    );
  });

  it("rejects an absolute path", () => {
    rejects([...BASE, { path: "/tmp/evil", body: "x" }], /\/tmp\/evil/, false);
  });

  it("rejects a .. path", () => {
    rejects([...BASE, { path: "package/../evil", body: "x" }], /package\/\.\.\/evil/);
  });

  it("rejects a fifo", () => {
    rejects([...BASE, { path: "package/f", type: "6" }], /package\/f/);
  });

  it("rejects a device", () => {
    rejects([...BASE, { path: "package/c", type: "3" }], /package\/c/);
  });

  it("rejects an entry type it does not know", () => {
    rejects([...BASE, { path: "package/q", type: "Q" }], /package\/q/);
  });

  it("rejects an entry outside package/ (npm layout)", () => {
    rejects([...BASE, { path: "other/a.js", body: "x" }], /other\/a\.js/);
  });

  it("unpacks a plain, uncompressed tar", () => {
    fs.writeFileSync(tgz, rawTar(BASE));
    unpackKit(tgz, target, { npmLayout: true });
    expect(fs.readFileSync(path.join(target, "package.json"), "utf8")).toBe('{"name":"k"}');
  });

  it("refuses a zstd-compressed tar, writing nothing", () => {
    fs.writeFileSync(tgz, zlib.zstdCompressSync(rawTar(BASE)));
    expect(() => unpackKit(tgz, target, { npmLayout: true })).toThrow(
      /is not a kit archive: expected a gzip-compressed tar/,
    );
    expect(fs.readdirSync(target)).toEqual([]);
  });

  it("refuses a gzip whose content is not a tar, writing nothing", () => {
    fs.writeFileSync(tgz, zlib.gzipSync(zlib.zstdCompressSync(rawTar(BASE))));
    expect(() => unpackKit(tgz, target, { npmLayout: true })).toThrow(UnpackError);
    expect(fs.readdirSync(target)).toEqual([]);
  });

  it("refuses a file that is a harmless tar and a zstd stream of another tar, writing nothing", () => {
    fs.writeFileSync(tgz, zstdPolyglot());
    expect(() => unpackKit(tgz, target, { npmLayout: true })).toThrow(/is not a kit archive/);
    expect(fs.readdirSync(target)).toEqual([]);
  });

  // The premise of the test above: zstd reads the other tar. Node 22's experimental zstd reads the
  // skippable frame differently; the refusal above holds there too.
  it.skipIf(Number(process.versions.node.split(".")[0]) < 24)(
    "builds a polyglot whose zstd stream is the other tar",
    () => {
      expect(zlib.zstdDecompressSync(zstdPolyglot()).subarray(0, 8).toString()).toBe("package/");
    },
  );

  it("rejects a corrupt archive", () => {
    fs.writeFileSync(tgz, "not a tarball");
    expect(() => unpackKit(tgz, target, { npmLayout: true })).toThrow(UnpackError);
  });
});

/**
 * Bytes that read as a plain tar with one harmless file, and as a zstd stream that holds another
 * tar (a file twice, in two cases, which the check refuses). The first tar header begins with an
 * empty zstd frame and a skippable frame that covers the rest of the harmless tar.
 */
function zstdPolyglot(): Buffer {
  const other = zlib.zstdCompressSync(
    rawTar([
      ...BASE.slice(0, 1),
      { path: "package/package.json", body: '{"name":"other"}' },
      { path: "package/X.txt", body: "first" },
      { path: "package/x.txt", body: "second" },
    ]),
  );
  const body = Buffer.from('{"name":"k"}');
  const first = Buffer.alloc(512);
  Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x20, 0x00, 0x01, 0x00, 0x00]).copy(first, 0);
  first.write("0000644\0", 100);
  first.write("0000000\0", 108);
  first.write("0000000\0", 116);
  first.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
  first.write("00000000000\0", 136);
  first.write("0", 156);
  first.write("ustar\0", 257);
  first.write("00", 263);
  first.write("package", 345);
  const rest = Buffer.concat([body, Buffer.alloc(512 - body.length), Buffer.alloc(1024)]);
  first.writeUInt32LE(0x184d2a50, 9);
  first.writeUInt32LE(512 + rest.length - 17, 13);
  first.write("        ", 148);
  let sum = 0;
  for (const byte of first) sum += byte;
  first.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return Buffer.concat([first, rest, other]);
}

describe("linkStaysInside", () => {
  it("resolves the target from the link's folder", () => {
    expect(linkStaysInside("node_modules/a", "../lib/a")).toBe(true);
    expect(linkStaysInside("node_modules/a", "../../lib/a")).toBe(false);
    expect(linkStaysInside("a", "/etc")).toBe(false);
    expect(linkStaysInside("a", "b/../../c")).toBe(false);
    expect(linkStaysInside("x/a", "../b/./c")).toBe(true);
    expect(linkStaysInside("a", "")).toBe(false);
  });
});
