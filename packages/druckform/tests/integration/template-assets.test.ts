import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn().mockReturnValue({ ok: true, log: "" }),
}));

import { renderCommand } from "../../src/commands/render.js";
import { runTectonic } from "../../src/latex/tectonic.js";

const FIXTURES = path.resolve(import.meta.dirname, "../fixtures");
const TEMPLATES = path.join(FIXTURES, "templates");
const LOGO_DIR = path.join(TEMPLATES, "logotheme");

afterEach(() => vi.restoreAllMocks());

describe("template-bundled assets end-to-end", () => {
  it("emits the absolute bundled-logo path into the document .tex", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = TEMPLATES;

    // Capture the document.tex content the composer writes before tectonic runs.
    const real = fs.writeFileSync;
    let texContent = "";
    vi.spyOn(fs, "writeFileSync").mockImplementation((file, data, ...rest) => {
      if (String(file).endsWith("document.tex")) texContent = String(data);
      return (real as unknown as typeof fs.writeFileSync)(file, data as never, ...(rest as []));
    });
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const outPdf = path.join(import.meta.dirname, "../../dist/test-assets-output.pdf");
    await renderCommand(
      "logotheme",
      undefined,
      path.join(FIXTURES, "documents/valid.md"),
      FIXTURES,
      outPdf,
      true, // --json
    );

    expect(texContent).toContain(`% logo=${path.join(LOGO_DIR, "logo.pdf")}`);
    expect(texContent).toContain(`% dir=${LOGO_DIR}`);

    Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  });

  async function renderTemp(
    markdown: string,
    files: string[],
    dirs: string[] = [],
  ): Promise<string[]> {
    process.env.DRUCKFORM_TEMPLATES_DIR = TEMPLATES;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "df-readable-"));
    try {
      const assets = path.join(tmp, "assets");
      fs.mkdirSync(assets);
      for (const d of dirs) fs.mkdirSync(path.join(assets, d));
      for (const f of files) fs.writeFileSync(path.join(tmp, f), "x");
      fs.writeFileSync(path.join(assets, "logo.png"), "x");
      const doc = path.join(assets, "doc.md");
      fs.writeFileSync(doc, `---\ntitle: T\n---\n\n${markdown}\n`);
      vi.spyOn(process.stdout, "write").mockImplementation(() => true);
      await renderCommand("logotheme", undefined, doc, assets, path.join(tmp, "out.pdf"), true);
      return vi.mocked(runTectonic).mock.calls.at(-1)?.[3] ?? [];
    } finally {
      Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  it("passes the template's asset to runTectonic", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = TEMPLATES;
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    await renderCommand(
      "logotheme",
      undefined,
      path.join(FIXTURES, "documents/valid.md"),
      FIXTURES,
      path.join(import.meta.dirname, "../../dist/test-assets-output.pdf"),
      true,
    );
    Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
    const readable = vi.mocked(runTectonic).mock.calls.at(-1)?.[3];
    expect(readable).toContain(path.join(LOGO_DIR, "logo.pdf"));
  });

  it("passes a document image inside the assets folder to runTectonic", async () => {
    const readable = await renderTemp("![logo](logo.png)", []);
    expect(readable.some((p) => p.endsWith(path.join("assets", "logo.png")))).toBe(true);
  });

  it("does not record an image that points outside the assets folder", async () => {
    const readable = await renderTemp("![x](../outside.png)", ["outside.png"]);
    expect(readable.some((p) => p.endsWith("outside.png"))).toBe(false);
  });

  it("does not record an image src that names a folder", async () => {
    const readable = await renderTemp(
      "![a](.)\n\n![b]()\n\n![c](./)\n\n![d](images)\n\n![logo](logo.png)",
      [],
      ["images"],
    );
    const inAssets = readable.filter((p) => p.includes(`${path.sep}assets`));
    expect(inAssets).toHaveLength(1);
    expect(inAssets[0]?.endsWith(path.join("assets", "logo.png"))).toBe(true);
  });
});
