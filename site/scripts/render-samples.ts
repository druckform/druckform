import { execFile } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { type Manifest, type PageImage, type Sample, samples } from "../src/samples.ts";

const PAGE_WIDTH = 1600;
const SMALL_WIDTH = 800;

interface Result {
  ok: boolean;
  stdout: string;
  /** Everything the command printed, for error messages. */
  output: string;
}

function run(command: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<Result> {
  const [file = "", ...args] = command;
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, env, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      // A string code means that the program didn't start.
      if (typeof error?.code === "string")
        reject(new Error(`cannot run ${file}: ${error.message}`));
      else resolve({ ok: !error, stdout, output: `${stdout}${stderr}`.trim() });
    });
  });
}

interface Finding {
  severity: string;
  component: string;
  message: string;
  file?: string;
  line?: number;
}

/** The findings in the output of `druck lint --json`, or undefined if it isn't JSON. */
function findingsOf(stdout: string): Finding[] | undefined {
  try {
    return JSON.parse(stdout).findings;
  } catch {
    return undefined;
  }
}

/** Turns each page of a PDF into `page-<n>.webp` and `page-<n>-800.webp` in `outDir`. */
async function pageImages(pdf: string, outDir: string, url: string): Promise<PageImage[]> {
  const tmp = mkdtempSync(join(tmpdir(), "druckform-pages-"));
  try {
    const scale = ["-scale-to-x", String(PAGE_WIDTH), "-scale-to-y", "-1"];
    const result = await run(
      ["pdftoppm", "-png", ...scale, pdf, join(tmp, "page")],
      tmp,
      process.env,
    );
    if (!result.ok) throw new Error(`pdftoppm failed for ${pdf}:\n${result.output}`);
    // pdftoppm pads the page numbers with zeros, so the names sort in page order.
    const files = readdirSync(tmp).sort();
    return await Promise.all(
      files.map(async (file, i) => {
        const name = `page-${i + 1}.webp`;
        const nameSmall = `page-${i + 1}-${SMALL_WIDTH}.webp`;
        const { width, height } = await sharp(join(tmp, file))
          .webp({ quality: 90 })
          .toFile(join(outDir, name));
        const { width: widthSmall } = await sharp(join(tmp, file))
          .resize({ width: SMALL_WIDTH })
          .webp({ quality: 90 })
          .toFile(join(outDir, nameSmall));
        return {
          src: `${url}/${name}`,
          width,
          height,
          srcSmall: `${url}/${nameSmall}`,
          widthSmall,
        };
      }),
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Renders the samples to `<publicDir>/samples/<slug>/` and writes the list of page images to
 * `manifestPath`. A sample with a lint error or warning stops it before anything is written.
 */
export async function renderSamples(o: {
  samples: Sample[];
  /** The druckform project with one `<slug>.md` per sample. */
  projectDir: string;
  publicDir: string;
  manifestPath: string;
  /** Command that starts druck. */
  druck: string[];
  /** Docker image to render with, instead of the one of druck's version. */
  image?: string;
}): Promise<Manifest> {
  for (const { slug } of o.samples) {
    const file = join(o.projectDir, `${slug}.md`);
    if (!existsSync(file)) throw new Error(`sample ${slug}: ${file} is missing`);
  }

  // The kits and templates of the person who runs this must not change the result.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DRUCKFORM_HOME: join(dirname(o.projectDir), ".druckform-home"),
  };
  delete env.DRUCKFORM_TEMPLATES_DIR;
  if (o.image) env.DRUCK_DOCKER_IMAGE = o.image;
  const druck = (...args: string[]) => run([...o.druck, ...args], o.projectDir, env);

  const install = await druck("kit", "install");
  if (!install.ok) throw new Error(`druck kit install failed:\n${install.output}`);

  for (const { slug } of o.samples) {
    const lint = await druck("lint", `${slug}.md`, "--json");
    const findings = findingsOf(lint.stdout);
    if (lint.ok && findings?.length === 0) continue;
    const lines = findings?.map(
      (f) =>
        `  ${f.severity} ${f.file ?? `${slug}.md`}:${f.line ?? "?"} ${f.component}: ${f.message}`,
    );
    throw new Error(`sample ${slug}: druck lint failed\n${lines?.join("\n") || lint.output}`);
  }

  const samplesDir = join(o.publicDir, "samples");
  rmSync(samplesDir, { recursive: true, force: true });
  rmSync(o.manifestPath, { force: true });

  const manifest: Manifest = {};
  for (const { slug } of o.samples) {
    const outDir = join(samplesDir, slug);
    const pdf = join(outDir, `${slug}.pdf`);
    mkdirSync(outDir, { recursive: true });
    const render = await druck(
      "render",
      `${slug}.md`,
      "--engine",
      "docker",
      "--json",
      "--out",
      pdf,
    );
    if (!render.ok) throw new Error(`sample ${slug}: druck render failed\n${render.output}`);
    copyFileSync(join(o.projectDir, `${slug}.md`), join(outDir, `${slug}.md`));
    manifest[slug] = { pages: await pageImages(pdf, outDir, `/samples/${slug}`) };
  }

  mkdirSync(dirname(o.manifestPath), { recursive: true });
  writeFileSync(o.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/**
 * The command for `DRUCK_BIN`. druck runs in the samples project, so a relative path is resolved
 * here. A bare name is looked up in `PATH`.
 */
export function druckCommand(bin: string): string[] {
  return [/[\\/]/.test(bin) ? resolve(bin) : bin];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = fileURLToPath(new URL("..", import.meta.url));
  const cli = join(site, "../packages/druckform/dist/cli.js");
  try {
    const manifest = await renderSamples({
      samples,
      projectDir: join(site, "samples"),
      publicDir: join(site, "public"),
      manifestPath: join(site, "src/generated/samples.json"),
      druck: process.env.DRUCK_BIN ? druckCommand(process.env.DRUCK_BIN) : [process.execPath, cli],
      image: process.env.DRUCK_DOCKER_IMAGE,
    });
    for (const [slug, { pages }] of Object.entries(manifest)) {
      console.log(`${slug}: ${pages.length} page(s)`);
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
