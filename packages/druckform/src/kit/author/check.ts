import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PREWARMED_PACKAGES } from "../../latex/prewarmed.js";
import { storeKitApproval } from "../../sandbox/approvals.js";
import { isInside, realPath } from "../../sandbox/owners.js";
import { Sandbox } from "../../sandbox/sandbox.js";
import { BUNDLED_TEMPLATES_DIR } from "../../template/catalog.js";
import { loadAllTemplates } from "../../template/loader.js";
import { resolveTemplate } from "../../template/resolver.js";
import { checkKit, type KitCheckResult } from "../install/check.js";
import { acquire } from "../install/commands.js";
import { lockedOrigin } from "../install/installed.js";
import { writeKitsBlock } from "../install/kit-list-file.js";
import { lockfileOf, writeLockfile } from "../install/lockfile.js";
import { parseKitDeclarations } from "../install/sources.js";
import { loadKitFolder } from "../loader.js";
import { KitPartError } from "../merge.js";

/** Where the example is rendered: a temp project listing the kit and a temp druckform home. */
export interface RenderContext {
  project: string;
  home: string;
  doc: string;
  out: string;
  /** Set when the render must run in Docker: code components need Node 26 to run locally. */
  engine?: "docker";
}

export type RenderFn = (ctx: RenderContext) => Promise<{ code: number; output: string }>;

export interface KitCheckReport {
  errors: string[];
  warnings: string[];
  rendered: "ok" | "failed" | "skipped";
}

const NODE_MAJOR = Number(process.versions.node.split(".")[0]);

const USEPACKAGE_RE = /\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{([^}]+)\}/g;

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The production dependencies that a published kit would not carry. */
function unbundledWarnings(dir: string): string[] {
  let pkg: {
    dependencies?: Record<string, string>;
    bundleDependencies?: string[] | boolean;
    bundledDependencies?: string[] | boolean;
  };
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  } catch {
    // checkKit reports an unreadable package.json.
    return [];
  }
  const bundled = pkg.bundleDependencies ?? pkg.bundledDependencies;
  if (bundled === true) return [];
  const listed = new Set(Array.isArray(bundled) ? bundled : []);
  return Object.keys(pkg.dependencies ?? {})
    .filter((dep) => !listed.has(dep))
    .map(
      (dep) =>
        `Dependency '${dep}' is not in bundleDependencies: publish with druck kit pack, or add it to bundleDependencies.`,
    );
}

/**
 * The LaTeX packages the kit's components put into the preamble that the kit does not list in
 * `druckform.latex` and the druckform image does not warm.
 */
async function latexWarnings(
  dir: string,
  check: KitCheckResult,
  nodeMajor: number,
): Promise<string[]> {
  if (check.hasCode && nodeMajor < 26) {
    return [
      `Kit '${check.name}' has code components, which load only on Node 26 or later, so the LaTeX packages of its components were not checked.`,
    ];
  }
  const kit = loadKitFolder(dir);
  const kits = new Map([[kit.name, kit]]);
  const templates = loadAllTemplates(BUNDLED_TEMPLATES_DIR);
  for (const [address, entry] of kit.templates) templates.set(address, entry);
  const use = [{ kit: kit.name }];
  const sandbox = new Sandbox({
    bundledDirs: [BUNDLED_TEMPLATES_DIR],
    kits: [kit],
    projectDir: dir,
    mode: "none",
  });
  const kitDir = realPath(dir);
  const known = new Set([...kit.latex, ...PREWARMED_PACKAGES]);
  const seen = new Set<string>();
  const warnings: string[] = [];
  try {
    for (const name of ["base", ...kit.templates.keys()]) {
      const resolved = await resolveTemplate(name, templates, { kits, use, sandbox });
      for (const [component, entry] of Object.entries(resolved.components)) {
        const { preamble } = entry.def;
        if (!preamble || !isInside(realPath(entry.sourcePath), kitDir)) continue;
        for (const match of preamble.matchAll(USEPACKAGE_RE)) {
          for (const raw of (match[1] ?? "").split(",")) {
            const p = raw.trim();
            const key = `${component}\n${p}`;
            if (p === "" || known.has(p) || seen.has(key)) continue;
            seen.add(key);
            warnings.push(
              `Component '${component}' loads LaTeX package '${p}', which the kit does not list in druckform.latex.`,
            );
          }
        }
      }
    }
  } catch (err) {
    // Not about LaTeX: no document could use the kit.
    if (err instanceof KitPartError) throw err;
    warnings.push(`The LaTeX packages of the kit's components were not checked: ${message(err)}`);
  } finally {
    sandbox.close();
  }
  return warnings;
}

/** druckform's own built CLI: next to this module in dist/, or dist/cli.js from src/. */
function cliFile(): string {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const bundled = path.join(dir, "cli.js");
  return fs.existsSync(bundled) ? bundled : path.resolve(dir, "../../../dist/cli.js");
}

/** Renders with druckform's own CLI, as a user would: the engine is chosen as for `render`. */
const defaultRender: RenderFn = (ctx) =>
  new Promise((resolve) => {
    const engine = ctx.engine ? ["--engine", ctx.engine] : [];
    const args = [cliFile(), "render", ctx.doc, "--out", ctx.out, ...engine];
    const child = spawn(process.execPath, args, {
      cwd: ctx.project,
      env: { ...process.env, DRUCKFORM_HOME: ctx.home },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (d: Buffer) => {
      output += d.toString();
    });
    child.stderr.on("data", (d: Buffer) => {
      output += d.toString();
    });
    child.on("error", (err) => resolve({ code: 1, output: err.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
  });

/** Why the render could not run at all (no render tools, no Docker), or undefined. */
function unavailable(result: { code: number; output: string }): string | undefined {
  const lines = result.output.split("\n").map((l) => l.trim());
  const line =
    result.code === 127
      ? lines.find((l) => l.includes("'docker' not found"))
      : lines.find((l) => l.includes("Cannot connect to the Docker daemon"));
  return line?.replace(/^druck:\s*/, "");
}

/**
 * The render's output without what only describes the run: the engine report, the temp
 * project's path and the profile line.
 */
function renderProblems(output: string): string {
  const lines = output.split("\n");
  const kept: string[] = [];
  let inReport = false;
  for (const line of lines) {
    if (line.startsWith("druck: engine=")) {
      inReport = true;
      continue;
    }
    if (inReport && /^\s+[✓✗]/.test(line)) continue;
    inReport = false;
    if (line.startsWith("project: ") || line.startsWith("Profile: ")) continue;
    kept.push(line);
  }
  return kept.join("\n").trim();
}

/**
 * Renders `example.md` as a user would: in a temp project that lists the kit as a folder kit,
 * with a temp druckform home that approves exactly the kit's declared permissions. Both are
 * removed afterwards. Below Node 26 a kit with code components renders in Docker, since its
 * components do not load locally there.
 */
async function renderExample(
  dir: string,
  check: KitCheckResult,
  render: RenderFn,
  report: KitCheckReport,
  nodeMajor: number,
): Promise<KitCheckReport["rendered"]> {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kit-check-project-"));
  const userHome = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kit-check-home-"));
  const home = path.join(userHome, ".druckform");
  try {
    const listFile = path.join(project, "druckform.yaml");
    const declared = parseKitDeclarations({ [check.name]: `file:${dir}` }, listFile);
    const decl = declared[0];
    if (decl === undefined) throw new Error(`Kit '${check.name}' could not be listed.`);
    writeKitsBlock(listFile, declared);
    const a = await acquire(check.name, decl.source, {
      cwd: project,
      npmrcDir: project,
      lockDir: project,
    });
    try {
      writeLockfile(lockfileOf(listFile), new Map([[a.name, a.entry]]));
      const origin = lockedOrigin(decl, a.entry, project);
      storeKitApproval(a.name, origin, a.entry.permissions, userHome);
    } finally {
      a.dispose();
    }
    const doc = path.join(project, "example.md");
    fs.copyFileSync(path.join(dir, "example.md"), doc);
    const ctx: RenderContext = { project, home, doc, out: path.join(project, "example.pdf") };
    const needsDocker = check.hasCode && nodeMajor < 26;
    if (needsDocker) ctx.engine = "docker";
    const result = await render(ctx);
    if (result.code === 0) return "ok";
    const reason = unavailable(result);
    if (reason !== undefined) {
      report.warnings.push(
        needsDocker
          ? "The example was not rendered: kits with code components need Node 26 or later, or Docker."
          : `The example was not rendered: ${reason}`,
      );
      return "skipped";
    }
    report.errors.push(`example.md did not render: ${renderProblems(result.output)}`);
    return "failed";
  } catch (err) {
    report.errors.push(`example.md did not render: ${message(err)}`);
    return "failed";
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(userHome, { recursive: true, force: true });
  }
}

/**
 * Checks a kit folder for its author: what `kit add` checks, LaTeX packages the kit does not
 * list, dependencies a publish would leave out, and (unless `noRender`) that `example.md`
 * renders.
 */
export async function kitCheck(opts: {
  dir: string;
  render?: RenderFn;
  noRender?: boolean;
  /** The Node major version; tests set it. */
  nodeMajor?: number;
}): Promise<KitCheckReport> {
  const dir = path.resolve(opts.dir);
  const nodeMajor = opts.nodeMajor ?? NODE_MAJOR;
  const report: KitCheckReport = { errors: [], warnings: [], rendered: "skipped" };
  let check: KitCheckResult | undefined;
  try {
    check = await checkKit(dir, undefined);
    report.warnings.push(...check.warnings);
  } catch (err) {
    report.errors.push(message(err));
  }
  report.warnings.push(...unbundledWarnings(dir));
  if (check === undefined) return report;
  try {
    report.warnings.push(...(await latexWarnings(dir, check, nodeMajor)));
  } catch (err) {
    // Loading the kit and its templates, or starting the sandbox, failed, or a component is a part.
    report.errors.push(message(err));
    return report;
  }
  if (!opts.noRender && fs.existsSync(path.join(dir, "example.md"))) {
    report.rendered = await renderExample(
      dir,
      check,
      opts.render ?? defaultRender,
      report,
      nodeMajor,
    );
  }
  return report;
}

/** `druck kit check [folder]`: prints errors and warnings; returns the exit code. */
export async function kitCheckCommand(
  dir: string,
  json: boolean,
  opts: { render?: RenderFn } = {},
): Promise<number> {
  const report = await kitCheck({ dir, ...opts });
  if (json) {
    const { errors, warnings } = report;
    process.stdout.write(`${JSON.stringify({ errors, warnings }, null, 2)}\n`);
  } else {
    for (const e of report.errors) console.error(`✗ ${e}`);
    for (const w of report.warnings) console.error(`! ${w}`);
    if (report.rendered === "ok") console.log("✓ example.md rendered.");
    if (report.errors.length === 0) console.log("✓ The kit passes the checks.");
  }
  return report.errors.length > 0 ? 1 : 0;
}
