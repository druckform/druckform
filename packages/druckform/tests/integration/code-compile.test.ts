import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

// The real one; the spy gives the tests its return value.
vi.mock("../../src/latex/tectonic.js", { spy: true });

import { renderCommand } from "../../src/commands/render.js";
import { runTectonic, type TectonicResult } from "../../src/latex/tectonic.js";
import { templateProject } from "../helpers/template-project.js";

// Real Tectonic compiles; skipped where Tectonic is not installed (the Docker e2e
// document compiles highlighted code in CI).
const hasTectonic = spawnSync("tectonic", ["--version"]).status === 0;
const FIXTURES = path.resolve(import.meta.dirname, "../fixtures");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "code-compile-"));
afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

const CODE_DOCUMENTS = path.join(FIXTURES, "documents/code");

async function render(file: string, template = "base", dir = CODE_DOCUMENTS) {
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
    template,
    // No external style: the template's fonts are available wherever Tectonic is.
    undefined,
    path.join(dir, file),
    FIXTURES,
    pdf,
    true,
  ).catch(() => {});
  vi.restoreAllMocks();
  const tectonic = vi.mocked(runTectonic).mock.results.at(-1)?.value as TectonicResult | undefined;
  return { result: JSON.parse(writes.join("")), exits, pdf, log: tectonic?.log };
}

describe.skipIf(!hasTectonic)("code blocks compile with Tectonic", () => {
  it.each(["compile-blocks.md"])(
    "%s",
    async (file) => {
      const { result, exits, pdf, log } = await render(file);
      expect(result.error ?? null).toBeNull();
      expect(exits).toEqual([]);
      expect(result.status).toBe("ok");
      expect(fs.statSync(pdf).size).toBeGreaterThan(1000);
      // Nothing runs off the page: long coloured strings and comments wrap too.
      expect(log).toContain("Running TeX");
      expect(log).not.toMatch(/Overfull \\hbox/);
    },
    300_000,
  );

  it("compiles inline code and ::code with a block:codeblock override that defines no code macros", async () => {
    const project = templateProject(path.join(FIXTURES, "templates"), [CODE_DOCUMENTS]);
    try {
      const { result, exits } = await render("override.md", "codeoverride", project);
      expect(result.error ?? null).toBeNull();
      expect(exits).toEqual([]);
      expect(result.status).toBe("ok");
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  }, 300_000);
});
