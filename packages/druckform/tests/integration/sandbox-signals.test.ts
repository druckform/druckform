import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bundleRestricted } from "../../src/sandbox/bundle.js";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/sandbox");

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sandbox-signals-")));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function goneWithin(pid: number, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!alive(pid)) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return !alive(pid);
}

/** Bundles `entry`; `alias` replaces packages, e.g. esbuild, which the host never calls. */
function build(entry: string, outfile: string, alias: Record<string, string> = {}): void {
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    outfile,
    logLevel: "silent",
    alias,
  });
}

/**
 * A druckform-like process: the sandbox scripts lie next to it as in `dist/`, it loads one
 * component whose code spins after loading, prints the child's pid and waits.
 */
async function startHost(): Promise<{ host: ReturnType<typeof spawn>; childPid: number }> {
  const dir = path.join(root, "host");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "package.json"), '{ "type": "module" }');
  build(path.join(SRC, "child.ts"), path.join(dir, "sandbox-child.js"));
  build(path.join(SRC, "bridge-worker.ts"), path.join(dir, "sandbox-bridge.js"));
  const project = path.join(root, "project");
  const src = path.join(project, "components", "spin.ts");
  fs.mkdirSync(path.dirname(src), { recursive: true });
  fs.writeFileSync(
    src,
    `import { z } from "zod";
setTimeout(() => { for (;;) {} }, 50);
export const schema = z.object({});
export const meta = { name: "spin", description: "spins", acceptsChildren: false };
export function render() { return ""; }
`,
  );
  fs.writeFileSync(path.join(dir, "bundle.js"), await bundleRestricted(src, project));
  fs.writeFileSync(
    path.join(dir, "host.ts"),
    `import fs from "node:fs";
import { RestrictedProcess } from ${JSON.stringify(path.join(SRC, "process.ts"))};
const proc = new RestrictedProcess({
  kind: "project",
  label: "the project",
  declaredIn: "druckform.yaml",
  permissions: { network: false, readProject: false, writeProject: false, programs: false, env: [] },
  readDirs: [${JSON.stringify(path.dirname(src))}],
  projectDir: ${JSON.stringify(project)},
});
proc.load(${JSON.stringify(src)}, fs.readFileSync(${JSON.stringify(path.join(dir, "bundle.js"))}, "utf8"));
process.stdout.write(String(proc.pid) + "\\n");
setInterval(() => {}, 1000);
`,
  );
  fs.writeFileSync(path.join(dir, "no-esbuild.js"), "export default {};");
  build(path.join(dir, "host.ts"), path.join(dir, "host.js"), {
    esbuild: path.join(dir, "no-esbuild.js"),
  });
  const host = spawn(process.execPath, [path.join(dir, "host.js")], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const childPid = await new Promise<number>((resolve, reject) => {
    let out = "";
    host.stdout?.on("data", (d) => {
      out += String(d);
      if (out.includes("\n")) resolve(Number(out.trim()));
    });
    host.on("exit", (code) => reject(new Error(`host exited with ${code}`)));
  });
  return { host, childPid };
}

describe("signals to druckform", () => {
  it.each(["SIGTERM", "SIGINT", "SIGHUP"] as const)(
    "%s ends a spinning child, and druckform ends by the signal",
    async (signal) => {
      const { host, childPid } = await startHost();
      expect(alive(childPid)).toBe(true);
      // Let the child start spinning: it can no longer notice that druckform is gone.
      await new Promise((r) => setTimeout(r, 300));
      const exited = new Promise<NodeJS.Signals | null>((r) => host.on("exit", (_c, s) => r(s)));
      host.kill(signal);
      expect(await exited).toBe(signal);
      try {
        expect(await goneWithin(childPid, 3000)).toBe(true);
      } finally {
        if (alive(childPid)) process.kill(childPid, "SIGKILL");
      }
    },
    20_000,
  );
});
