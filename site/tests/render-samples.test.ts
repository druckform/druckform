import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { druckCommand, renderSamples } from "../scripts/render-samples.ts";
import type { Sample } from "../src/samples.ts";

/** A PDF with empty A4 pages. */
function pdf(pages: number): string {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    ...Array(pages).fill("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>"),
  ];
  let out = "%PDF-1.4\n";
  const xref = objects.map((body, i) => {
    const entry = `${String(out.length).padStart(10, "0")} 00000 n \n`;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return entry;
  });
  const size = objects.length + 1;
  return (
    `${out}xref\n0 ${size}\n0000000000 65535 f \n${xref.join("")}` +
    `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${out.length}\n%%EOF\n`
  );
}

/**
 * Logs each call. `lint` prints `<slug>.lint.json` if the test wrote one and fails on an error in
 * it, as druck does. `render` copies `<slug>.fixture.pdf` and fails if there is none.
 */
const FAKE_DRUCK = `
import { appendFileSync, copyFileSync, existsSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
const { DRUCKFORM_HOME: home, DRUCKFORM_TEMPLATES_DIR: templates, DRUCK_DOCKER_IMAGE: image } = process.env;
appendFileSync("calls.jsonl", JSON.stringify({ args, home, templates, image }) + "\\n");
if (args[0] === "lint") {
  const file = args[1].replace(/\\.md$/, ".lint.json");
  const findings = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  const ok = !findings.some((f) => f.severity === "error");
  console.log(JSON.stringify({ ok, findings }));
  process.exit(ok ? 0 : 1);
}
if (args[0] === "render") {
  if (!existsSync(args[1].replace(/\\.md$/, ".fixture.pdf"))) {
    console.log(JSON.stringify({ status: "error", findings: [{ message: "LaTeX failed" }] }));
    process.exit(1);
  }
  copyFileSync(args[1].replace(/\\.md$/, ".fixture.pdf"), args[args.indexOf("--out") + 1]);
  console.log(JSON.stringify({ status: "ok" }));
}
`;

const sample = (slug: string): Sample => ({ slug, name: slug, summary: slug, previewAlt: slug });

describe("renderSamples", () => {
  let site: string;
  let projectDir: string;
  let publicDir: string;
  let manifestPath: string;

  beforeEach(() => {
    site = mkdtempSync(join(tmpdir(), "samples-"));
    projectDir = join(site, "samples");
    publicDir = join(site, "public");
    manifestPath = join(site, "src/generated/samples.json");
    mkdirSync(projectDir);
    writeFileSync(join(site, "druck.mjs"), FAKE_DRUCK);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(site, { recursive: true, force: true });
  });

  function write(slug: string, pages: number, findings?: object[]): void {
    writeFileSync(join(projectDir, `${slug}.md`), `# ${slug}\n`);
    writeFileSync(join(projectDir, `${slug}.fixture.pdf`), pdf(pages));
    if (findings) writeFileSync(join(projectDir, `${slug}.lint.json`), JSON.stringify(findings));
  }

  const run = (slugs: string[], image?: string) =>
    renderSamples({
      samples: slugs.map(sample),
      projectDir,
      publicDir,
      manifestPath,
      druck: [process.execPath, join(site, "druck.mjs")],
      image,
    });

  const calls = () =>
    readFileSync(join(projectDir, "calls.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

  it("writes PDF, Markdown and two image sizes per page", async () => {
    write("a", 2);
    const manifest = await run(["a"]);

    const out = join(publicDir, "samples/a");
    expect(readdirSync(out).sort()).toEqual([
      "a.md",
      "a.pdf",
      "page-1-800.webp",
      "page-1.webp",
      "page-2-800.webp",
      "page-2.webp",
    ]);
    expect(readFileSync(join(out, "a.md"), "utf8")).toBe("# a\n");
    expect(manifest.a?.pages.map((p) => p.src)).toEqual([
      "/samples/a/page-1.webp",
      "/samples/a/page-2.webp",
    ]);
    expect(manifest.a?.pages.map((p) => p.srcSmall)).toEqual([
      "/samples/a/page-1-800.webp",
      "/samples/a/page-2-800.webp",
    ]);
    expect(manifest.a?.pages[0]?.widthSmall).toBe(800);
    expect((await sharp(join(out, "page-1-800.webp")).metadata()).width).toBe(800);
    expect(manifest.a?.pages[0]?.width).toBe(1600);
    expect(manifest.a?.pages[0]?.height).toBeCloseTo((1600 * 842) / 595, -1);
    expect(JSON.parse(readFileSync(manifestPath, "utf8"))).toEqual(manifest);
  });

  it("numbers the images of a long document in page order", async () => {
    write("a", 11);
    const manifest = await run(["a"]);
    expect(manifest.a?.pages.map((p) => p.src)).toEqual(
      Array.from({ length: 11 }, (_, i) => `/samples/a/page-${i + 1}.webp`),
    );
  });

  it("removes pages of an earlier render", async () => {
    write("a", 3);
    await run(["a"]);
    write("a", 1);
    await run(["a"]);
    expect(readdirSync(join(publicDir, "samples/a")).sort()).toEqual([
      "a.md",
      "a.pdf",
      "page-1-800.webp",
      "page-1.webp",
    ]);
  });

  it("installs the kits first, with a home folder of its own", async () => {
    vi.stubEnv("DRUCKFORM_TEMPLATES_DIR", "/somewhere");
    vi.stubEnv("DRUCKFORM_HOME", "/real-home");
    write("a", 1);
    await run(["a"], "druckform:test");

    expect(calls().map((c) => c.args.slice(0, 2).join(" "))).toEqual([
      "kit install",
      "lint a.md",
      "render a.md",
    ]);
    expect(calls()[2].args.join(" ")).toContain("--engine docker");
    for (const call of calls()) {
      expect(call.home).toBe(join(site, ".druckform-home"));
      expect(call.templates).toBeUndefined();
      expect(call.image).toBe("druckform:test");
    }
  });

  it.each(["error", "warning"])("stops at a lint %s and names the sample", async (severity) => {
    write("good", 1);
    write("bad", 1, [
      { severity, component: "link", message: "unknown anchor: #x", file: "bad.md", line: 7 },
    ]);
    await expect(run(["good", "bad"])).rejects.toThrow(
      new RegExp(`bad[^]*${severity}[^]*bad\\.md:7[^]*unknown anchor: #x`),
    );
    expect(existsSync(manifestPath)).toBe(false);
  });

  it("keeps the earlier output and renders nothing when lint fails", async () => {
    write("a", 1);
    const manifest = await run(["a"]);
    rmSync(join(projectDir, "calls.jsonl"));
    write("b", 1, [{ severity: "error", component: "link", message: "broken" }]);
    await expect(run(["a", "b"])).rejects.toThrow(/sample b/);

    expect(calls().map((c) => c.args[0])).toEqual(["kit", "lint", "lint"]);
    expect(existsSync(join(publicDir, "samples/a/page-1.webp"))).toBe(true);
    expect(JSON.parse(readFileSync(manifestPath, "utf8"))).toEqual(manifest);
  });

  it("stops when a render fails and names the sample", async () => {
    write("a", 1);
    rmSync(join(projectDir, "a.fixture.pdf"));
    await expect(run(["a"])).rejects.toThrow(/sample a: druck render failed[\s\S]*LaTeX failed/);
    expect(existsSync(manifestPath)).toBe(false);
  });

  it("stops when a listed sample has no Markdown file", async () => {
    write("a", 1);
    await expect(run(["a", "gone"])).rejects.toThrow(/gone\.md/);
  });
});

describe("druckCommand", () => {
  it("resolves a relative path against the current folder", () => {
    expect(druckCommand("../bin/druck")).toEqual([resolve("../bin/druck")]);
  });

  it("leaves a bare name to PATH", () => {
    expect(druckCommand("druck")).toEqual(["druck"]);
  });
});
