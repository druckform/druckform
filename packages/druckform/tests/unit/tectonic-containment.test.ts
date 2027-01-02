import type { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ContainmentError, runTectonic } from "../../src/latex/tectonic.js";

type Call = { command: string; args: string[]; options: { cwd?: string } };
type Outcome = { status?: number | null; stdout?: string; stderr?: string; error?: Error };

let root: string;
let workDir: string;
let binDir: string;
let tex: string;
let out: string;
let logo: string;
let calls: Call[];
let spawn: typeof spawnSync;
let ON: NodeJS.ProcessEnv;

/** A spawn that records its call; a successful run writes the PDF Tectonic would. */
function fake(outcome: Outcome = { status: 0, stdout: "", stderr: "" }): typeof spawnSync {
  return ((command: string, args: string[], options: { cwd?: string }) => {
    calls.push({ command, args, options });
    if (outcome.status === 0) fs.writeFileSync(path.join(workDir, "document.pdf"), "%PDF");
    return { status: null, stdout: "", stderr: "", ...outcome };
  }) as unknown as typeof spawnSync;
}

function executable(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "#!/bin/sh\n");
  fs.chmodSync(file, 0o755);
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-contain-")));
  workDir = path.join(root, "work");
  binDir = path.join(root, "bin");
  fs.mkdirSync(workDir);
  executable(path.join(binDir, "tectonic"));
  tex = path.join(workDir, "document.tex");
  fs.writeFileSync(tex, "\\relax\n");
  out = path.join(root, "out", "doc.pdf");
  logo = path.join(root, "logo.png");
  fs.writeFileSync(logo, "png");
  calls = [];
  spawn = fake();
  ON = {
    DRUCKFORM_LATEX_CONTAINMENT: "landlock",
    PATH: binDir,
    TECTONIC_CACHE_DIR: path.join(root, "cache"),
  };
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("runTectonic containment", () => {
  it("runs tectonic directly when the variable is not set", () => {
    runTectonic(tex, out, undefined, [], { spawn, env: { PATH: binDir } });
    expect(calls[0]?.command).toBe("tectonic");
    expect(calls[0]?.options.cwd).toBe(workDir);
    expect(calls[0]?.args.at(-1)).toBe(tex);
  });

  it("runs setpriv with the work folder as cwd when the variable is set", () => {
    const result = runTectonic(tex, out, undefined, [logo], { spawn, env: ON });
    expect(result.ok).toBe(true);
    const call = calls[0] as Call;
    expect(call.command).toBe("setpriv");
    expect(call.options.cwd).toBe(workDir);
    expect(call.args).toContain(`path-beneath:read-file:${logo}`);
    if (fs.existsSync("/usr")) expect(call.args).toContain("path-beneath:read-file,read-dir:/usr");
    expect(call.args.some((a) => a.endsWith(`:${workDir}`) && a.includes("write-file"))).toBe(true);
    expect(call.args.at(-1)).toBe(tex);
    expect(fs.readFileSync(out, "utf8")).toBe("%PDF");
  });

  it("creates the Tectonic cache folder so setpriv can open it", () => {
    runTectonic(tex, out, undefined, [], { spawn, env: ON });
    const cache = path.join(root, "cache");
    expect(fs.statSync(cache).isDirectory()).toBe(true);
    expect(calls[0]?.args.some((a) => a.endsWith(`:${cache}`) && a.includes("write-file"))).toBe(
      true,
    );
  });

  it("uses the real path of a tectonic that is a symlink", () => {
    const realTectonic = path.join(root, "real", "tectonic");
    executable(realTectonic);
    fs.rmSync(path.join(binDir, "tectonic"));
    fs.symlinkSync(realTectonic, path.join(binDir, "tectonic"));
    runTectonic(tex, out, undefined, [], { spawn, env: ON });
    expect(calls[0]?.args).toContain(
      `path-beneath:execute,read-file:${fs.realpathSync(realTectonic)}`,
    );
  });

  it("skips a PATH entry whose tectonic is not executable", () => {
    const first = path.join(root, "first");
    fs.mkdirSync(first);
    fs.writeFileSync(path.join(first, "tectonic"), "not executable");
    runTectonic(tex, out, undefined, [], {
      spawn,
      env: { ...ON, PATH: [first, binDir].join(path.delimiter) },
    });
    expect(calls[0]?.args).toContain(
      `path-beneath:execute,read-file:${path.join(binDir, "tectonic")}`,
    );
  });

  it("reports a missing tectonic when PATH has none", () => {
    expect(() =>
      runTectonic(tex, out, undefined, [], { spawn, env: { ...ON, PATH: workDir } }),
    ).toThrow(/tectonic.*DRUCK_ENGINE=docker/s);
    expect(calls).toHaveLength(0);
  });

  it("throws ContainmentError when setpriv cannot apply Landlock", () => {
    spawn = fake({
      status: 1,
      stdout: "",
      stderr: "setpriv: landlock_create_ruleset failed: Function not implemented\n",
    });
    expect(() => runTectonic(tex, out, undefined, [], { spawn, env: ON })).toThrow(
      ContainmentError,
    );
    expect(() => runTectonic(tex, out, undefined, [], { spawn, env: ON })).toThrow(
      /could not be contained.*Function not implemented/s,
    );
  });

  it("says what the Docker host needs, with its kernel version, when setpriv fails", () => {
    spawn = fake({
      status: 1,
      stdout: "",
      stderr: "setpriv: landlock_create_ruleset failed: Invalid argument\n",
    });
    expect(() => runTectonic(tex, out, undefined, [], { spawn, env: ON })).toThrow(
      `(host kernel ${os.release()}; druckform's Docker image needs Linux 5.13 or later with Landlock enabled)`,
    );
  });

  it("throws ContainmentError, not a missing-tectonic error, when setpriv is missing", () => {
    spawn = fake({ error: Object.assign(new Error("spawn setpriv ENOENT"), { code: "ENOENT" }) });
    expect(() => runTectonic(tex, out, undefined, [], { spawn, env: ON })).toThrow(
      ContainmentError,
    );
    expect(() => runTectonic(tex, out, undefined, [], { spawn, env: ON })).toThrow(
      /setpriv.*could not be contained|could not be contained.*setpriv/s,
    );
  });

  it("reports a LaTeX error inside the container as a normal failed render", () => {
    spawn = fake({
      status: 1,
      stdout: "",
      stderr: "error: document.tex:3: Undefined control sequence\n",
    });
    const result = runTectonic(tex, out, undefined, [], { spawn, env: ON });
    expect(result.ok).toBe(false);
    expect(result.contained).toBe(true);
  });

  it("says a failed render ran uncontained when the variable is not set", () => {
    spawn = fake({ status: 1, stdout: "", stderr: "error: document.tex:3: x\n" });
    const result = runTectonic(tex, out, undefined, [], { spawn, env: { PATH: binDir } });
    expect(result.ok).toBe(false);
    expect(result.contained).toBe(false);
  });
});

describe("TeX's own log after a failure", () => {
  const modes: [string, () => NodeJS.ProcessEnv][] = [
    ["uncontained", () => ({ PATH: binDir })],
    ["contained", () => ON],
  ];

  it.each(modes)("is in the result, %s", (_, env) => {
    fs.writeFileSync(path.join(workDir, "document.log"), "! für: Größe.\n");
    const failing = fake({ status: 1, stderr: "error: x" });
    const result = runTectonic(tex, out, undefined, [], { spawn: failing, env: env() });
    expect(result).toMatchObject({ ok: false, log: "error: x", texLog: "! für: Größe.\n" });
    expect(fs.readFileSync(result.logPath as string, "utf8")).toBe(
      "error: x\ndocument.log:\n! für: Größe.\n",
    );
  });

  it.each(modes)("is left out when TeX did not run, %s", (_, env) => {
    const failing = fake({ status: 1, stderr: "error: x" });
    const result = runTectonic(tex, out, undefined, [], { spawn: failing, env: env() });
    expect(result).not.toHaveProperty("texLog");
    expect(fs.readFileSync(result.logPath as string, "utf8")).toBe("error: x");
  });
});
