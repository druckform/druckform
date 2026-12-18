import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/latex/tectonic.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/latex/tectonic.js")>();
  return {
    ...actual,
    runTectonic: vi.fn(() => {
      throw new actual.ContainmentError("LaTeX could not be contained: x");
    }),
  };
});

import { renderCommand } from "../../src/commands/render.js";
import { runTectonic } from "../../src/latex/tectonic.js";
import type { RenderContract } from "../../src/sdk/types.js";
import { run } from "../helpers/run-command.js";
import { writeFiles } from "../helpers/temp-kit.js";

let root: string;
beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-contain-render-")));
  writeFiles(root, { "doc.md": "# Doc\n" });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("a render that cannot be contained", () => {
  it("reports an error with one finding instead of crashing", async () => {
    const { out, code } = await run<RenderContract>(() =>
      renderCommand(
        undefined,
        undefined,
        path.join(root, "doc.md"),
        root,
        path.join(root, "doc.pdf"),
        true,
      ),
    );
    expect(code).toBe(1);
    expect(out.status).toBe("error");
    expect(out.error?.findings).toEqual([
      expect.objectContaining({
        severity: "error",
        component: "document",
        message: expect.stringContaining("could not be contained"),
      }),
    ]);
    expect(fs.existsSync(path.join(root, "doc.pdf"))).toBe(false);
  });
});

describe("a contained render that LaTeX fails", () => {
  const HINT =
    "LaTeX ran contained: it can read only the document's images and files from ctx.asset.";
  const render = () =>
    run<RenderContract>(() =>
      renderCommand(
        undefined,
        undefined,
        path.join(root, "doc.md"),
        root,
        path.join(root, "doc.pdf"),
        true,
      ),
    );
  const failing = (contained: boolean) =>
    vi.mocked(runTectonic).mockReturnValueOnce({
      ok: false,
      log: "! LaTeX Error: File `missing.sty' not found.\n",
      contained,
    });

  it("adds a line saying what LaTeX could read", async () => {
    failing(true);
    const { out, code } = await render();
    expect(code).toBe(1);
    expect(out.error?.findings.at(-1)).toEqual({
      severity: "warning",
      component: "document",
      message: HINT,
    });
    expect(out.error?.summary).not.toBe(HINT);
  });

  it("does not add the line when LaTeX ran uncontained", async () => {
    failing(false);
    const { out } = await render();
    expect(out.status).toBe("error");
    expect(out.error?.findings.some((f) => f.message === HINT)).toBe(false);
  });
});
