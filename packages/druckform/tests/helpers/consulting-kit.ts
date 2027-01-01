import { createRequire } from "node:module";
import path from "node:path";
import { vi } from "vitest";
import { kitAdd } from "../../src/kit/install/commands.js";
import type { Asker } from "../../src/sandbox/approvals.js";

const require = createRequire(import.meta.url);

/** Whether this Node runs a kit's code components, such as the consulting kit's `finding`. */
export const RUNS_KIT_CODE = Number(process.versions.node.split(".")[0]) >= 26;

/** What a document that uses the consulting kit gets on Node below 26. */
export const CONSULTING_NEEDS_NODE_26 = `Kit '@druckform/consulting-kit' contains code and needs Node 26 or later; this is Node ${process.versions.node}. Upgrade to Node 26, or render with --engine docker.`;

/** The folder of the consulting kit at the version package.json pins. */
export function consultingKitDir(): string {
  return path.dirname(require.resolve("@druckform/consulting-kit/package.json"));
}

/** Says yes to every question, as a user in a terminal who approves would. */
const APPROVES: Asker = { interactive: true, ask: () => Promise.resolve(true) };

/**
 * Adds the consulting kit with `druck kit add file:<folder>`, user-wide with `global` or
 * outside a project, else to the project around `cwd`. Throws with the command's output
 * when it fails; prints nothing otherwise.
 */
export async function addConsultingKit(opts: { global: boolean; cwd: string }): Promise<void> {
  let output = "";
  const capture = (...args: unknown[]) => {
    output += `${args.join(" ")}\n`;
  };
  const log = vi.spyOn(console, "log").mockImplementation(capture);
  const error = vi.spyOn(console, "error").mockImplementation(capture);
  try {
    const code = await kitAdd(`file:${consultingKitDir()}`, { ...opts, asker: APPROVES });
    if (code !== 0) throw new Error(`druck kit add of the consulting kit failed:\n${output}`);
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}
