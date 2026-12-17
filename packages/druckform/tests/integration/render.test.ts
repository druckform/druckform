import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// We can't run tectonic in tests, so mock it
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn().mockReturnValue({ ok: true, log: "" }),
}));

vi.mock("../../src/diagram/mermaid.js", () => ({
  renderMermaid: vi.fn().mockReturnValue("/tmp/fake-mermaid.pdf"),
}));

import fs from "node:fs";
import os from "node:os";
import { renderCommand } from "../../src/commands/render.js";
import { renderMermaid } from "../../src/diagram/mermaid.js";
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
    Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
    fs.unlinkSync(emptyStyle);
  });

  describe("multi-file documents", () => {
    const MULTI = path.join(FIXTURES, "documents/multi");

    async function run(file: string, options?: { profile?: string; includeDrafts?: boolean }) {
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
          options,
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

    it("carries the resolved profile in the contract", async () => {
      const { out } = await run("index.md");
      expect(out.profile).toEqual({
        name: "client",
        source: "default",
        includeDrafts: false,
        draftsSource: "default",
      });
    });

    it("carries the profile on a parse error, resolved from the root frontmatter", async () => {
      const { out } = await run("missing-internal.md");
      expect(out.status).toBe("error");
      expect(out.profile).toMatchObject({ name: "internal", source: "frontmatter" });
    });

    it("lets the profile option beat frontmatter", async () => {
      const { out } = await run("missing-internal.md", { profile: "client" });
      expect(out.profile).toMatchObject({ name: "client", source: "flag" });
    });

    it("reports a bad frontmatter profile as a frontmatter error", async () => {
      const { out, exits } = await run("bad-profile.md");
      expect(exits[0]).toBe(1);
      expect(out.status).toBe("error");
      expect(out.error.findings[0]).toMatchObject({ component: "frontmatter" });
      expect(out.error.summary).toMatch(/profile must be 'client' or 'internal' \(got 'public'\)/);
    });

    it("fails on an unknown lang before running LaTeX", async () => {
      const { out, exits } = await run("bad-lang.md");
      expect(exits[0]).toBe(1);
      expect(out.status).toBe("error");
      expect(out.error.summary).toBe("unknown lang 'xx' (supported: en, de, fr, es, it, nl)");
      expect(out.error.findings[0]).toMatchObject({ component: "frontmatter" });
      expect(runTectonic).not.toHaveBeenCalled();
    });

    it("prints the profile line first in text mode", async () => {
      vi.mocked(runTectonic).mockReturnValue({ ok: true, log: "" });
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(console, "log").mockImplementation(() => {});
      await renderCommand(
        "base",
        STYLES,
        path.join(MULTI, "index.md"),
        MULTI,
        path.join(import.meta.dirname, "../../dist/test-multi.pdf"),
        false,
        { includeDrafts: true },
      );
      expect(err.mock.calls[0]?.[0]).toBe(
        "Profile: client (default) · drafts: included (--include-drafts)",
      );
      vi.restoreAllMocks();
    });

    it("never pre-renders a diagram inside hidden content", async () => {
      async function renderAs(profile: string): Promise<{ calls: number; tex: string }> {
        vi.mocked(renderMermaid).mockReset();
        vi.mocked(renderMermaid).mockReturnValue("/tmp/fake-mermaid.pdf");
        let tex = "";
        vi.mocked(runTectonic).mockImplementation((texPath: string) => {
          tex = fs.readFileSync(texPath, "utf8");
          return { ok: true, log: "" };
        });
        vi.spyOn(process.stdout, "write").mockImplementation(() => true);
        await renderCommand(
          "base",
          STYLES,
          path.join(FIXTURES, "documents/hidden-diagram.md"),
          FIXTURES,
          path.join(import.meta.dirname, "../../dist/test-hidden.pdf"),
          true,
          { profile },
        );
        const calls = vi.mocked(renderMermaid).mock.calls.length;
        vi.restoreAllMocks();
        return { calls, tex };
      }
      const client = await renderAs("client");
      expect(client.calls).toBe(0);
      expect(client.tex).toContain("Visible");
      expect(client.tex).not.toContain("\\includegraphics[width=\\linewidth");
      const internal = await renderAs("internal");
      expect(internal.calls).toBe(1);
      expect(internal.tex).toContain("fake-mermaid.pdf");
    });

    it("renders the profiles fixture differently per profile", async () => {
      async function renderAs(options: { profile: string; includeDrafts?: boolean }) {
        let tex = "";
        vi.mocked(runTectonic).mockImplementation((texPath: string) => {
          tex = fs.readFileSync(texPath, "utf8");
          return { ok: true, log: "" };
        });
        const writes: string[] = [];
        vi.spyOn(process.stdout, "write").mockImplementation((s) => {
          writes.push(String(s));
          return true;
        });
        await renderCommand(
          "base",
          STYLES,
          path.join(FIXTURES, "documents/profiles/index.md"),
          FIXTURES,
          path.join(import.meta.dirname, "../../dist/test-profiles.pdf"),
          true,
          options,
        );
        vi.restoreAllMocks();
        return { tex, out: JSON.parse(writes.join("")) };
      }
      const client = await renderAs({ profile: "client" });
      expect(client.out.status).toBe("ok");
      expect(client.out.profile).toMatchObject({ name: "client", source: "flag" });
      expect(client.tex).toContain("Client-only callout");
      expect(client.tex).not.toContain("Internal-only paragraph");
      expect(client.tex).not.toContain("Draft-only paragraph");
      expect(client.tex).not.toContain("Included-file text");
      expect(client.tex).not.toContain("Confirm the delivery date");
      expect(client.tex).not.toContain("DRAFT");
      expect(client.out.warnings ?? []).toEqual(
        expect.arrayContaining([expect.objectContaining({ component: "todo" })]),
      );

      const internal = await renderAs({ profile: "internal", includeDrafts: true });
      expect(internal.out.profile).toMatchObject({ name: "internal", includeDrafts: true });
      expect(internal.tex).not.toContain("Client-only callout");
      expect(internal.tex).toContain("Internal-only paragraph");
      expect(internal.tex).toContain("Draft-only paragraph");
      expect(internal.tex).toContain("Included-file text");
      expect(internal.tex).toContain("Confirm the delivery date");
      expect(internal.tex).toContain("druckWatermarkMark");
    });

    async function renderDoc(file: string) {
      let tex = "";
      vi.mocked(runTectonic).mockImplementation((texPath: string) => {
        tex = fs.readFileSync(texPath, "utf8");
        return { ok: true, log: "" };
      });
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
      await renderCommand(
        "base",
        STYLES,
        path.join(FIXTURES, "documents", file),
        FIXTURES,
        path.join(import.meta.dirname, "../../dist/test-bad-audience.pdf"),
        true,
      ).catch(() => {});
      vi.restoreAllMocks();
      return { out: JSON.parse(writes.join("")), exits, tex };
    }

    it("nested landscape stops render before compile", async () => {
      vi.mocked(runTectonic).mockClear();
      const { out, exits } = await renderDoc("nested-landscape.md");
      expect(exits[0]).toBe(1);
      expect(out.status).toBe("error");
      expect(out.error.summary).toBe(
        "landscape must be at the top level of the document (it is inside 'callout'); move it to the top level",
      );
      expect(out.error.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            component: "landscape",
            message:
              "landscape must be at the top level of the document (it is inside 'callout'); move it to the top level",
          }),
        ]),
      );
      expect(runTectonic).not.toHaveBeenCalled();
    });

    it("renders a top-level landscape from an included file", async () => {
      const { out, exits, tex } = await renderDoc("landscape-include.md");
      expect(exits).toEqual([]);
      expect(out.status).toBe("ok");
      expect(tex).toMatch(
        /\\begin\{landscape\}[\s\S]*Wide included table[\s\S]*\\end\{landscape\}/,
      );
    });

    it("bad chart data stops render before compile", async () => {
      vi.mocked(runTectonic).mockClear();
      const { out, exits } = await renderDoc("charts/bad-number.md");
      expect(exits[0]).toBe(1);
      expect(out.status).toBe("error");
      expect(out.error.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ component: "chart", file: "bad-number.md", line: 6 }),
        ]),
      );
      expect(runTectonic).not.toHaveBeenCalled();
    });

    it("a bad code attribute stops render before compile", async () => {
      vi.mocked(runTectonic).mockClear();
      const { out, exits } = await renderDoc("code/bad-highlight.md");
      expect(exits[0]).toBe(1);
      expect(out.status).toBe("error");
      expect(out.error.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ component: "code", file: "bad-highlight.md", line: 5 }),
        ]),
      );
      expect(runTectonic).not.toHaveBeenCalled();
    });

    it("renders a four-colon landscape around a three-colon container", async () => {
      const { out, exits, tex } = await renderDoc("fence-length.md");
      expect(exits).toEqual([]);
      expect(out.status).toBe("ok");
      expect(out.warnings ?? []).toEqual([]);
      expect(tex).toMatch(/\\begin\{landscape\}[\s\S]*Inner box[\s\S]*\\end\{landscape\}/);
      expect(tex).not.toContain("::");
      expect(tex).toContain("After.");
    });

    it("rejects an unknown audience value on a block with file and line", async () => {
      const { out, exits } = await renderDoc("bad-audience.md");
      expect(exits[0]).toBe(1);
      expect(out.status).toBe("error");
      expect(out.error.findings[0]).toMatchObject({
        message: "audience must be 'internal', 'client' or 'all' (got 'clent')",
        file: "bad-audience.md",
        line: 7,
      });
    });

    it("rejects an unknown audience value on an inline directive", async () => {
      const { out, exits } = await renderDoc("bad-audience-inline.md");
      expect(exits[0]).toBe(1);
      expect(out.status).toBe("error");
      expect(out.error.summary).toBe(
        "audience must be 'internal', 'client' or 'all' (got 'clent')",
      );
    });
  });

  describe("residual leak paths", () => {
    async function render(template: string, file: string) {
      process.env.DRUCKFORM_TEMPLATES_DIR = path.join(FIXTURES, "templates");
      vi.mocked(runTectonic).mockClear();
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
      await renderCommand(
        template,
        STYLES,
        path.join(FIXTURES, "documents", file),
        FIXTURES,
        path.join(import.meta.dirname, "../../dist/test-residual.pdf"),
        true,
        { profile: "client" },
      ).catch(() => {});
      vi.restoreAllMocks();
      Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
      return { out: JSON.parse(writes.join("")), exits };
    }

    it("fails on an invalid audience in a component's defaults", async () => {
      const { out, exits } = await render("aliasaudiencetypo", "alias-typo.md");
      expect(exits).toEqual([1]);
      expect(out.status).toBe("error");
      expect(out.profile.name).toBe("client");
      expect(out.error.findings).toEqual([
        {
          severity: "error",
          component: "intern",
          message:
            "component 'intern': audience must be 'internal', 'client' or 'all' (got 'intrnal')",
        },
      ]);
      expect(runTectonic).not.toHaveBeenCalled();
    });

    it("renders with valid component defaults", async () => {
      const { out, exits } = await render("aliasvis", "valid.md");
      expect(exits).toEqual([]);
      expect(out.status).toBe("ok");
    });

    it("warns about an unclosed fence and still produces the PDF", async () => {
      const { out, exits } = await render("base", "unclosed-fence.md");
      expect(exits).toEqual([]);
      expect(out.status).toBe("ok");
      expect(out.warnings).toEqual([
        {
          severity: "warning",
          component: "document",
          message: "unclosed code fence (opened at line 7)",
          file: "unclosed-fence.md",
          line: 7,
        },
      ]);
    });
  });

  describe("visibility warnings", () => {
    it("keeps every todo form, alias-defaulted audience and fenced ::: out of the client tex", async () => {
      process.env.DRUCKFORM_TEMPLATES_DIR = path.join(FIXTURES, "templates");
      let tex = "";
      vi.mocked(runTectonic).mockImplementation((texPath: string) => {
        tex = fs.readFileSync(texPath, "utf8");
        return { ok: true, log: "" };
      });
      const writes: string[] = [];
      vi.spyOn(process.stdout, "write").mockImplementation((s) => {
        writes.push(String(s));
        return true;
      });
      await renderCommand(
        "aliasvis",
        STYLES,
        path.join(FIXTURES, "documents/todo-forms.md"),
        FIXTURES,
        path.join(import.meta.dirname, "../../dist/test-todo-forms.pdf"),
        true,
        { profile: "client" },
      );
      vi.restoreAllMocks();
      vi.mocked(runTectonic).mockReturnValue({ ok: true, log: "" });
      Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
      const out = JSON.parse(writes.join(""));
      expect(out.status).toBe("ok");
      expect(tex).toContain("Public outro");
      for (const secret of [
        "LEAFSECRET",
        "BLOCKSECRET",
        "ALIASSECRET",
        "DEFAULTSECRET",
        "FENCESECRET",
      ]) {
        expect(tex).not.toContain(secret);
      }
      expect(
        out.warnings
          .filter((w: { component: string }) => w.component === "todo")
          .map((w: { line: number }) => w.line),
      ).toEqual([7, 9, 13]);
    });

    it("renders a client document with an open todo and warns", async () => {
      vi.mocked(runTectonic).mockReturnValue({ ok: true, log: "" });
      const writes: string[] = [];
      vi.spyOn(process.stdout, "write").mockImplementation((s) => {
        writes.push(String(s));
        return true;
      });
      await renderCommand(
        "base",
        STYLES,
        path.join(FIXTURES, "documents/multi/todo-open.md"),
        FIXTURES,
        path.join(import.meta.dirname, "../../dist/test-todo.pdf"),
        true,
        { profile: "client" },
      );
      vi.restoreAllMocks();
      const out = JSON.parse(writes.join(""));
      expect(out.status).toBe("ok");
      expect(out.warnings).toEqual([
        expect.objectContaining({
          severity: "warning",
          component: "todo",
          file: "todo-open.md",
          line: 5,
        }),
      ]);
    });

    it("warns about broken links and still produces the PDF", async () => {
      vi.mocked(runTectonic).mockReturnValue({ ok: true, log: "" });
      const writes: string[] = [];
      vi.spyOn(process.stdout, "write").mockImplementation((s) => {
        writes.push(String(s));
        return true;
      });
      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "druck-links-"));
      try {
        await renderCommand(
          "base",
          STYLES,
          path.join(FIXTURES, "documents/links/index.md"),
          FIXTURES,
          path.join(outDir, "links.pdf"),
          true,
          { profile: "client" },
        );
      } finally {
        fs.rmSync(outDir, { recursive: true, force: true });
      }
      vi.restoreAllMocks();
      const out = JSON.parse(writes.join(""));
      expect(out.status).toBe("ok");
      expect(out.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            severity: "warning",
            component: "link",
            message: "link to file not included: missing.md",
            file: "a.md",
            line: 9,
          }),
          expect.objectContaining({
            component: "ref",
            message: "unresolved section reference: nowhere",
          }),
        ]),
      );
    });
  });
});

describe("renderCommand changelog", () => {
  it("fails with an error contract before running tectonic", async () => {
    vi.mocked(runTectonic).mockClear();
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
        "base",
        STYLES,
        path.join(FIXTURES, "documents/bad-changelog.md"),
        FIXTURES,
        path.join(os.tmpdir(), "bad-changelog.pdf"),
        true,
      ),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(out.status).toBe("error");
    expect(out.error.summary).toBe("changelog entry 2 (1.1) has no 'change'");
    expect(out.error.findings[0].component).toBe("changelog");
    expect(exits).toEqual([1]);
    expect(runTectonic).not.toHaveBeenCalled();
  });
});

describe("renderCommand malformed frontmatter", () => {
  it("fails with an error contract naming the file and line", async () => {
    vi.mocked(runTectonic).mockClear();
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
        "base",
        STYLES,
        path.join(FIXTURES, "documents/bad-frontmatter-yaml.md"),
        FIXTURES,
        path.join(os.tmpdir(), "bad-frontmatter-yaml.pdf"),
        true,
      ),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(out.status).toBe("error");
    expect(out.error.findings[0]).toMatchObject({
      severity: "error",
      component: "document",
      file: "bad-frontmatter-yaml.md",
    });
    expect(out.error.findings[0].message).toMatch(/^frontmatter is not valid YAML: /);
    expect(typeof out.error.findings[0].line).toBe("number");
    expect(exits).toEqual([1]);
    expect(runTectonic).not.toHaveBeenCalled();
  });
});

describe("renderCommand glossary", () => {
  it("fails with an error contract before running tectonic", async () => {
    vi.mocked(runTectonic).mockClear();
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
        "base",
        STYLES,
        path.join(FIXTURES, "documents/glossary-lint/index.md"),
        FIXTURES,
        path.join(os.tmpdir(), "glossary-lint.pdf"),
        true,
      ),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(out.status).toBe("error");
    expect(out.error.summary).toBe("glossary file not found: missing.yaml");
    expect(out.error.findings[0].component).toBe("glossary");
    expect(exits).toEqual([1]);
    expect(runTectonic).not.toHaveBeenCalled();
  });
});
