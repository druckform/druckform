import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// We can't run tectonic in tests, so mock it
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn().mockReturnValue({ ok: true, log: "" }),
}));

import { renderCommand } from "../../src/commands/render.js";
import { runTectonic } from "../../src/latex/tectonic.js";

const FIXTURES = path.resolve(import.meta.dirname, "../fixtures");
const STYLES = path.resolve(import.meta.dirname, "../../styles/example/style.yaml");

describe("render integration", () => {
  it("produces ok contract for a valid document", async () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });

    const outPdf = path.join(import.meta.dirname, "../../dist/test-output.pdf");

    await renderCommand(
      "base",
      STYLES,
      path.join(FIXTURES, "documents/valid.md"),
      FIXTURES,
      outPdf,
      true, // --json
    );

    const out = JSON.parse(writes.join(""));
    expect(out.schemaVersion).toBe("1");
    expect(out.status).toBe("ok");

    vi.restoreAllMocks();
  });

  it("produces error contract when token coverage fails", async () => {
    // An empty external style; rendered against the `tokengap` fixture template,
    // whose `gap` component requires `brand-highlight` — a token that neither the
    // empty style nor the inherited base style provides — so token coverage fails.
    // (`base` now supplies a default for every token its own bundled components
    // require, so this can no longer be exercised via a bundled template.)
    const fs = await import("node:fs");
    const os = await import("node:os");
    const emptyStyle = path.join(os.tmpdir(), "empty-style.yaml");
    fs.writeFileSync(emptyStyle, "$schema: style-v1\ntokens: {}", "utf8");
    process.env.DRUCKFORM_TEMPLATES_DIR = path.resolve(
      import.meta.dirname,
      "../fixtures/templates",
    );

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

    await expect(
      renderCommand(
        "tokengap",
        emptyStyle,
        path.join(FIXTURES, "documents/valid.md"),
        FIXTURES,
        "/tmp/out.pdf",
        true,
      ),
    ).rejects.toThrow("exit");

    const out = JSON.parse(writes.join(""));
    expect(out.schemaVersion).toBe("1");
    expect(out.status).toBe("error");
    expect(exits[0]).toBe(1);

    vi.restoreAllMocks();
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    fs.unlinkSync(emptyStyle);
  });

  describe("multi-file documents", () => {
    const MULTI = path.join(FIXTURES, "documents/multi");

    async function run(file: string) {
      // vi.restoreAllMocks() in earlier tests resets the module mock's return value
      vi.mocked(runTectonic).mockReturnValue({ ok: true, log: "" });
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
      let threw = false;
      try {
        await renderCommand(
          "base",
          STYLES,
          path.join(MULTI, file),
          MULTI,
          path.join(import.meta.dirname, "../../dist/test-multi.pdf"),
          true,
        );
      } catch {
        threw = true;
      }
      vi.restoreAllMocks();
      return { out: JSON.parse(writes.join("")), exits, threw };
    }

    it("reports an include error as a document finding with file and line", async () => {
      const { out, exits, threw } = await run("missing.md");
      expect(threw).toBe(true);
      expect(exits[0]).toBe(1);
      expect(out.status).toBe("error");
      expect(out.error.findings[0]).toMatchObject({
        component: "document",
        file: "missing.md",
      });
      expect(typeof out.error.findings[0].line).toBe("number");
    });

    it("reports a component error in an included file with that file and line", async () => {
      const { out, threw } = await run("badcomp.md");
      expect(threw).toBe(true);
      expect(out.status).toBe("error");
      expect(out.error.findings[0]).toMatchObject({
        severity: "error",
        file: "sub/b.md",
        line: 3,
      });
      expect(out.error.findings[0].message).toContain("Unknown component 'nosuch'");
    });

    it("surfaces parse-time warnings in the ok contract", async () => {
      const { out } = await run("index.md");
      expect(out.status).toBe("ok");
      expect(out.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            component: "include",
            file: "index.md",
            message: expect.stringContaining("frontmatter of 02-body.md ignored"),
          }),
        ]),
      );
    });
  });
});
