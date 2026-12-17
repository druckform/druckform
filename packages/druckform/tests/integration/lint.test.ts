import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Capture stdout/stderr for --json assertions
import { describe, expect, it, vi } from "vitest";
import { lintCommand } from "../../src/commands/lint.js";

const FIXTURES = path.resolve(import.meta.dirname, "../fixtures");

describe("lint integration", () => {
  it("reports ok for a valid document", async () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });

    Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
    // Override bundled templates path via env for test isolation
    await lintCommand("base", path.join(FIXTURES, "documents/valid.md"), undefined, true);

    const out = JSON.parse(writes.join(""));
    expect(out.schemaVersion).toBe("1");
    expect(out.ok).toBe(true);

    vi.restoreAllMocks();
  });

  it("reports error for missing required param", async () => {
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
      lintCommand(
        "base",
        path.join(FIXTURES, "documents/invalid-missing-required.md"),
        undefined,
        true,
      ),
    ).rejects.toThrow("exit");

    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(out.findings.length).toBeGreaterThan(0);
    expect(exits[0]).toBe(1);

    vi.restoreAllMocks();
  });

  it("accepts the reserved `raw` directive (matches the composer, which handles it itself)", async () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });

    await lintCommand("base", path.join(FIXTURES, "documents/raw-directive.md"), undefined, true);

    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(true);
    expect(out.findings).toEqual([]);

    vi.restoreAllMocks();
  });

  it("rejects renderer-internal names used as a directive", async () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });
    vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });

    await expect(
      lintCommand("base", path.join(FIXTURES, "documents/internal-directive.md"), undefined, true),
    ).rejects.toThrow("exit");

    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(out.findings.map((f: { component: string }) => f.component)).toContain("document");
    expect(out.findings[0].message).toMatch(/renderer-internal/);

    vi.restoreAllMocks();
  });

  describe("multi-file documents", () => {
    const MULTI = path.join(FIXTURES, "documents/multi");

    async function run(file: string, strict = false) {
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
      try {
        await lintCommand("base", path.join(MULTI, file), undefined, true, strict);
      } catch {
        // process.exit mocked
      }
      vi.restoreAllMocks();
      return { out: JSON.parse(writes.join("")), exits };
    }

    it("passes with warnings only", async () => {
      const { out, exits } = await run("index.md");
      expect(out.ok).toBe(true);
      expect(exits).toEqual([]);
      expect(out.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            severity: "warning",
            message: expect.stringContaining("frontmatter of 02-body.md ignored"),
          }),
        ]),
      );
    });

    it("fails on warnings with strict", async () => {
      const { out, exits } = await run("index.md", true);
      expect(out.ok).toBe(false);
      expect(exits[0]).toBe(1);
    });

    it("reports include errors with file", async () => {
      const { out, exits } = await run("missing.md");
      expect(out.ok).toBe(false);
      expect(out.findings[0]).toMatchObject({ component: "document", file: "missing.md" });
      expect(exits[0]).toBe(1);
    });

    it("prints warnings as file:line in text mode", async () => {
      const errs: string[] = [];
      vi.spyOn(console, "error").mockImplementation((...a) => {
        errs.push(a.join(" "));
      });
      vi.spyOn(console, "log").mockImplementation(() => {});
      await lintCommand("base", path.join(MULTI, "index.md"), undefined, false);
      vi.restoreAllMocks();
      expect(errs.join("\n")).toMatch(
        /\[warning\] include index\.md:\d+: frontmatter of 02-body\.md ignored/,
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
      expect(out.ok).toBe(false);
      expect(out.profile).toMatchObject({ name: "internal", source: "frontmatter" });
    });

    it("reports a bad frontmatter profile as a frontmatter error", async () => {
      const { out, exits } = await run("bad-profile.md");
      expect(exits[0]).toBe(1);
      expect(out.findings[0]).toMatchObject({ component: "frontmatter" });
      expect(out.findings[0].message).toMatch(/got 'public'/);
    });

    it("reports an unknown lang as a frontmatter error", async () => {
      const { out, exits } = await run("bad-lang.md");
      expect(exits[0]).toBe(1);
      expect(out.findings).toContainEqual({
        severity: "error",
        component: "frontmatter",
        message: "unknown lang 'xx' (supported: en, de, fr, es, it, nl)",
      });
    });

    it("prints the profile line first in text mode", async () => {
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(process, "exit").mockImplementation(() => {
        throw new Error("exit");
      });
      try {
        await lintCommand("base", path.join(MULTI, "index.md"), undefined, false, false, {
          profile: "internal",
        });
      } catch {
        // process.exit mocked
      }
      expect(err.mock.calls[0]?.[0]).toBe("Profile: internal (--profile) · drafts: hidden");
      vi.restoreAllMocks();
    });
  });

  it("reports component errors in an included file with that file and line", async () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });
    vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });

    await expect(
      lintCommand("base", path.join(FIXTURES, "documents/multi/badcomp.md"), undefined, true),
    ).rejects.toThrow("exit");

    const out = JSON.parse(writes.join(""));
    expect(out.findings[0]).toMatchObject({
      component: "nosuch",
      file: "sub/b.md",
      line: 3,
    });
    vi.restoreAllMocks();
  });

  it("lints hidden content too, treating internal blocks and engine attrs as valid", async () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });
    vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    await expect(
      lintCommand("base", path.join(FIXTURES, "documents/hidden-lint.md"), undefined, true),
    ).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    vi.restoreAllMocks();
    const msgs = out.findings.map(
      (f: { component: string; message: string }) => `${f.component}: ${f.message}`,
    );
    expect(msgs.some((m: string) => /^nosuchcomp: Unknown component/.test(m))).toBe(true);
    expect(msgs.some((m: string) => /^callout:/.test(m))).toBe(true);
    expect(msgs.some((m: string) => /^internal:/.test(m))).toBe(false);
    expect(out.findings).toHaveLength(2);
  });

  it("rejects an unknown audience value with file and line", async () => {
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
      lintCommand("base", path.join(FIXTURES, "documents/bad-audience.md"), undefined, true),
    ).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    vi.restoreAllMocks();
    expect(exits[0]).toBe(1);
    expect(out.ok).toBe(false);
    expect(out.findings[0]).toMatchObject({
      message: "audience must be 'internal', 'client' or 'all' (got 'clent')",
      file: "bad-audience.md",
      line: 7,
    });
  });

  describe("residual leak paths", () => {
    async function lintWith(template: string, file: string) {
      process.env.DRUCKFORM_TEMPLATES_DIR = path.join(FIXTURES, "templates");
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
      await lintCommand(template, path.join(FIXTURES, "documents", file), undefined, true, false, {
        profile: "client",
      }).catch(() => {});
      vi.restoreAllMocks();
      Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
      return { out: JSON.parse(writes.join("")), exits };
    }

    it("fails on an invalid audience in a component's defaults", async () => {
      const { out, exits } = await lintWith("aliasaudiencetypo", "alias-typo.md");
      expect(exits).toEqual([1]);
      expect(out.ok).toBe(false);
      expect(out.profile.name).toBe("client");
      expect(out.findings).toEqual([
        {
          severity: "error",
          component: "intern",
          message:
            "component 'intern': audience must be 'internal', 'client' or 'all' (got 'intrnal')",
        },
      ]);
    });

    it("accepts valid component defaults", async () => {
      const { out, exits } = await lintWith("aliasvis", "valid.md");
      expect(exits).toEqual([]);
      expect(out.ok).toBe(true);
    });

    it("reports an unclosed fence as an error", async () => {
      const { out, exits } = await lintWith("base", "unclosed-fence.md");
      expect(exits).toEqual([1]);
      expect(out.findings).toContainEqual({
        severity: "error",
        component: "document",
        message: "unclosed code fence (opened at line 7)",
        file: "unclosed-fence.md",
        line: 7,
      });
    });
  });

  describe("open todos and inline audience", () => {
    async function lintDoc(file: string, options: { profile?: string; allowTodos?: boolean } = {}) {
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
      await lintCommand(
        "base",
        path.join(FIXTURES, "documents", file),
        undefined,
        true,
        false,
        options,
      ).catch(() => {});
      vi.restoreAllMocks();
      return { out: JSON.parse(writes.join("")), exits };
    }

    it("fails the client profile on an open todo with file and line", async () => {
      const { out, exits } = await lintDoc("multi/todo-open.md", { profile: "client" });
      expect(exits[0]).toBe(1);
      expect(out.findings).toEqual([
        expect.objectContaining({
          severity: "error",
          component: "todo",
          file: "todo-open.md",
          line: 5,
          message: "open todo: confirm the figure (ana)",
        }),
      ]);
    });

    it("passes with --allow-todos", async () => {
      const { out, exits } = await lintDoc("multi/todo-open.md", {
        profile: "client",
        allowTodos: true,
      });
      expect(exits).toEqual([]);
      expect(out.ok).toBe(true);
    });

    it("passes the internal profile", async () => {
      const { out, exits } = await lintDoc("multi/todo-open.md", { profile: "internal" });
      expect(exits).toEqual([]);
      expect(out.ok).toBe(true);
    });

    it("reports leaf, container and aliased todos in the client profile", async () => {
      process.env.DRUCKFORM_TEMPLATES_DIR = path.join(FIXTURES, "templates");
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
      await lintCommand(
        "aliasvis",
        path.join(FIXTURES, "documents/todo-forms.md"),
        undefined,
        true,
        false,
        { profile: "client" },
      ).catch(() => {});
      vi.restoreAllMocks();
      Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
      const out = JSON.parse(writes.join(""));
      expect(exits[0]).toBe(1);
      expect(
        out.findings
          .filter((f: { component: string }) => f.component === "todo")
          .map((f: { message: string; line: number }) => [f.line, f.message]),
      ).toEqual([
        [7, "open todo: LEAFSECRET (ana)"],
        [9, "open todo: BLOCKSECRET (bo)"],
        [13, "open todo: ALIASSECRET (cy)"],
      ]);
    });

    it("reports an invalid inline audience in any profile", async () => {
      const { out, exits } = await lintDoc("bad-audience-inline.md", { profile: "internal" });
      expect(exits[0]).toBe(1);
      expect(out.findings[0]).toMatchObject({
        severity: "error",
        component: "badge",
        file: "bad-audience-inline.md",
        line: 5,
        message: "audience must be 'internal', 'client' or 'all' (got 'clent')",
      });
    });
  });

  describe("links", () => {
    async function run(strict: boolean) {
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
      try {
        await lintCommand(
          "base",
          path.join(FIXTURES, "documents/links/index.md"),
          undefined,
          true,
          strict,
        );
      } catch {
        // process.exit mocked
      }
      vi.restoreAllMocks();
      return { out: JSON.parse(writes.join("")), exits };
    }

    it("lists broken links and section references as warnings and passes", async () => {
      const { out, exits } = await run(false);
      expect(exits).toEqual([]);
      expect(out.ok).toBe(true);
      expect(out.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            severity: "warning",
            component: "link",
            message: "unknown anchor: b.md#nope",
            file: "a.md",
            line: 9,
          }),
          expect.objectContaining({
            severity: "warning",
            component: "ref",
            message: "unresolved section reference: nowhere",
          }),
        ]),
      );
    });

    it("fails on them with strict", async () => {
      const { out, exits } = await run(true);
      expect(out.ok).toBe(false);
      expect(exits).toEqual([1]);
    });
  });
});

describe("lint table attributes", () => {
  it("fails on a widths mismatch and reports file and line", async () => {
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
      lintCommand("base", path.join(FIXTURES, "documents/table-widths/index.md"), undefined, true),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(exits).toEqual([1]);
    expect(out.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "error",
          component: "table",
          message: "widths has 3 values but the table has 2 columns",
          file: "index.md",
          line: 9,
        }),
      ]),
    );
  });
});

describe("lint nested landscape", () => {
  it("nested landscape is a lint error", async () => {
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
      lintCommand("base", path.join(FIXTURES, "documents/nested-landscape.md"), undefined, true),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(exits).toEqual([1]);
    expect(out.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "error",
          component: "landscape",
          message:
            "landscape must be at the top level of the document (it is inside 'callout'); move it to the top level",
          file: "nested-landscape.md",
          line: 4,
        }),
      ]),
    );
  });
});

describe("lintCommand changelog", () => {
  it("reports a changelog entry without 'change'", async () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });
    vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    await expect(
      lintCommand("base", path.join(FIXTURES, "documents/bad-changelog.md"), undefined, true),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(out.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "error",
          component: "changelog",
          message: "changelog entry 2 (1.1) has no 'change'",
        }),
      ]),
    );
  });
});

describe("lintCommand malformed frontmatter", () => {
  it("reports a document error instead of crashing", async () => {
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
      lintCommand(
        "base",
        path.join(FIXTURES, "documents/bad-frontmatter-yaml.md"),
        undefined,
        true,
      ),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(out.findings).toEqual([
      expect.objectContaining({
        severity: "error",
        component: "document",
        file: "bad-frontmatter-yaml.md",
        message: expect.stringMatching(/^frontmatter is not valid YAML: /),
      }),
    ]);
    expect(exits).toEqual([1]);
  });
});

describe("lintCommand glossary", () => {
  it("reports a missing glossary file and an undefined term", async () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });
    vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    await expect(
      lintCommand("base", path.join(FIXTURES, "documents/glossary-lint/index.md"), undefined, true),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(out.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "error",
          component: "glossary",
          message: "glossary file not found: missing.yaml",
        }),
        expect.objectContaining({
          severity: "warning",
          component: "term",
          message: "term 'SLA' has no glossary definition (used once)",
          file: "index.md",
          line: 8,
        }),
      ]),
    );
  });
});

describe("lint charts", () => {
  it("reports bad chart data with file and line", async () => {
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
      lintCommand("base", path.join(FIXTURES, "documents/charts/bad-number.md"), undefined, true),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(exits).toEqual([1]);
    expect(out.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "error",
          component: "chart",
          message: expect.stringContaining("High: '1,000' is not a number"),
          file: "bad-number.md",
          line: 6,
        }),
      ]),
    );
  });
});

describe("lint code", () => {
  it("reports a marked line outside the code with file and line", async () => {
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
      lintCommand("base", path.join(FIXTURES, "documents/code/bad-highlight.md"), undefined, true),
    ).rejects.toThrow("exit");
    vi.restoreAllMocks();
    const out = JSON.parse(writes.join(""));
    expect(exits).toEqual([1]);
    expect(out.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "error",
          component: "code",
          message: "highlight: line 9 is outside the code (lines 1-1)",
          file: "bad-highlight.md",
          line: 5,
        }),
      ]),
    );
  });
});

describe("lint inline components", () => {
  async function lintText(body: string) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "druck-lint-inline-"));
    const file = path.join(dir, "doc.md");
    fs.writeFileSync(file, `---\ntemplate: base\n---\n\n${body}\n`);
    const writes: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      writes.push(String(s));
      return true;
    });
    vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    try {
      await lintCommand("base", file, undefined, true).catch((e: Error) => {
        if (e.message !== "exit") throw e;
      });
    } finally {
      vi.restoreAllMocks();
      fs.rmSync(dir, { recursive: true, force: true });
    }
    const out = JSON.parse(writes.join("")) as {
      findings: { severity: string; component?: string; message: string; line?: number }[];
    };
    return out.findings.filter((f) => f.severity === "error");
  }

  it("reports an unknown inline component with its line", async () => {
    const errors = await lintText(":nope[x]");
    expect(errors).toEqual([
      expect.objectContaining({
        component: "nope",
        message: expect.stringContaining("Unknown component 'nope'"),
        line: 5,
      }),
    ]);
  });

  it("reports an invalid parameter of an inline component", async () => {
    const errors = await lintText(":ref[a]{show=wrong}");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.component).toBe("ref");
  });

  it("reports a block-only component used inline", async () => {
    const errors = await lintText(":callout[x]");
    expect(errors).toEqual([
      expect.objectContaining({
        component: "callout",
        message: expect.stringContaining("Component 'callout' cannot be used inline"),
      }),
    ]);
  });

  it("checks inline components in hidden content too", async () => {
    const errors = await lintText(":nope[x]{audience=internal}");
    expect(errors).toHaveLength(1);
  });

  it.each([":raw[x]{format=latex}", ":term[API]", "`:nope[x]`", "meet at 10:30"])(
    "accepts %s",
    async (body) => {
      expect(await lintText(body)).toEqual([]);
    },
  );
});
