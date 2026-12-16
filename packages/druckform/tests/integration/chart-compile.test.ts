import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { renderCommand } from "../../src/commands/render.js";

// Real Tectonic compiles; skipped where Tectonic is not installed (the Docker e2e
// check compiles every chart type in CI).
const hasTectonic = spawnSync("tectonic", ["--version"]).status === 0;
const FIXTURES = path.resolve(import.meta.dirname, "../fixtures");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "chart-compile-"));
afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

async function render(file: string) {
  const writes: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    writes.push(String(s));
    return true;
  });
  const exits: number[] = [];
  vi.spyOn(process, "exit").mockImplementation((n) => {
    exits.push(n ?? 0);
    throw new Error("exit");
  });
  const pdf = path.join(out, `${path.basename(file, ".md")}.pdf`);
  await renderCommand(
    "base",
    // No external style: the template's fonts are available wherever Tectonic is.
    undefined,
    path.join(FIXTURES, "documents/charts", file),
    FIXTURES,
    pdf,
    true,
  ).catch(() => {});
  vi.restoreAllMocks();
  return { result: JSON.parse(writes.join("")), exits, pdf };
}

describe.skipIf(!hasTectonic)("charts compile with Tectonic", () => {
  it.each(["compile-axis.md", "compile-pie-waterfall.md", "compile-radar-risk.md"])(
    "%s",
    async (file) => {
      const { result, exits, pdf } = await render(file);
      expect(result.error ?? null).toBeNull();
      expect(exits).toEqual([]);
      expect(result.status).toBe("ok");
      expect(fs.statSync(pdf).size).toBeGreaterThan(1000);
    },
    300_000,
  );
});
