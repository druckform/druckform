import fs from "node:fs";
import zlib from "node:zlib";

/** One tar entry. `type` is the ustar type flag: "0" file, "1" hard link, "2" symlink, "5" folder, "6" fifo. */
export interface RawEntry {
  path: string;
  type?: string;
  linkpath?: string;
  body?: string;
}

function field(header: Buffer, offset: number, length: number, value: string): void {
  header.write(value, offset, length, "utf8");
}

function octal(header: Buffer, offset: number, length: number, value: number): void {
  field(header, offset, length, `${value.toString(8).padStart(length - 1, "0")}\0`);
}

/**
 * The bytes of an uncompressed ustar archive with exactly the given entries, unchecked: node-tar
 * refuses hard links to nowhere, fifos and absolute paths, which the tests need.
 */
export function rawTar(entries: RawEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const e of entries) {
    const type = e.type ?? "0";
    const body = Buffer.from(type === "0" ? (e.body ?? "") : "");
    const header = Buffer.alloc(512);
    field(header, 0, 100, e.path);
    octal(header, 100, 8, type === "5" ? 0o755 : 0o644);
    octal(header, 108, 8, 0);
    octal(header, 116, 8, 0);
    octal(header, 124, 12, body.length);
    octal(header, 136, 12, 0);
    header.fill(" ", 148, 156);
    field(header, 156, 1, type);
    field(header, 157, 100, e.linkpath ?? "");
    field(header, 257, 6, "ustar\0");
    field(header, 263, 2, "00");
    let sum = 0;
    for (const byte of header) sum += byte;
    field(header, 148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
    blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

/** Writes `rawTar(entries)` gzipped. */
export function writeRawTgz(file: string, entries: RawEntry[]): void {
  fs.writeFileSync(file, zlib.gzipSync(rawTar(entries)));
}
