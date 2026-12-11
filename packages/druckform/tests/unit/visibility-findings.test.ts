import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDocument, parseMarkdownString } from "../../src/parse/parser.js";
import { visibilityFindings } from "../../src/parse/visibility-findings.js";
import type { ProfileInfo } from "../../src/sdk/types.js";

const MULTI = path.resolve(import.meta.dirname, "../fixtures/documents/multi");

const client = (includeDrafts = false): ProfileInfo => ({
  name: "client",
  source: "default",
  includeDrafts,
  draftsSource: "default",
});
const internal: ProfileInfo = { ...client(), name: "internal" };
const lint = { checkTodos: true, severity: "error" as const };

describe("visibilityFindings: todos", () => {
  it("reports an open todo with who and line", () => {
    const doc = parseMarkdownString("a\n\nb :todo[fix *this*]{who=ana} c\n");
    expect(visibilityFindings(doc, client(), lint)).toEqual([
      { severity: "error", component: "todo", message: "open todo: fix this (ana)", line: 3 },
    ]);
  });

  it("does not report todos in fenced code (literal text)", () => {
    const doc = parseMarkdownString("```\n:todo[x]\n```\n\n~~~md\n:todo[y]{who=a}\n~~~\n");
    expect(visibilityFindings(doc, client(), lint)).toEqual([]);
  });

  it("finds a todo inside :::internal in an included file, with that file and line", () => {
    const doc = parseDocument(path.join(MULTI, "todo-hidden-include.md"));
    const f = visibilityFindings(doc, client(), lint);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      component: "todo",
      file: "sub/todo-internal.md",
      line: 4,
      message: "open todo: check legal (bo)",
    });
  });

  it("reports nothing in the internal profile or with checkTodos off", () => {
    const doc = parseMarkdownString(":todo[x]\n");
    expect(visibilityFindings(doc, internal, lint)).toEqual([]);
    expect(visibilityFindings(doc, client(), { ...lint, checkTodos: false })).toEqual([]);
  });

  it("uses the requested severity", () => {
    const doc = parseMarkdownString(":todo[x]\n");
    expect(visibilityFindings(doc, client(), { ...lint, severity: "warning" })[0]?.severity).toBe(
      "warning",
    );
  });
});

describe("visibilityFindings: drafts", () => {
  const src = [
    "inline :badge[b]{draft} here",
    "",
    ":::draft",
    "inner :todo[z]",
    ":::",
    "",
    ':::callout{title="t" draft}',
    "x",
    ":::",
  ].join("\n");

  it("reports draft blocks, draft attributes and inline drafts when drafts are included", () => {
    const doc = parseMarkdownString(src);
    const f = visibilityFindings(doc, client(true), { checkTodos: false, severity: "warning" });
    expect(f.map((x) => [x.component, x.line])).toEqual([
      ["draft", 1],
      ["draft", 3],
      ["draft", 7],
    ]);
    expect(f[0]?.message).toBe("draft content rendered in the client profile");
  });

  it("reports no drafts when they are not included or in internal", () => {
    const doc = parseMarkdownString(src);
    const o = { checkTodos: false, severity: "warning" as const };
    expect(visibilityFindings(doc, client(false), o)).toEqual([]);
    expect(visibilityFindings(doc, { ...internal, includeDrafts: true }, o)).toEqual([]);
  });
});

describe("visibilityFindings: inline audience", () => {
  it("reports an invalid inline audience when checkAudience is on", () => {
    const doc = parseMarkdownString("x\n\nText :badge[x]{audience=clent} end\n");
    const f = visibilityFindings(doc, internal, { ...lint, checkAudience: true });
    expect(f).toEqual([
      {
        severity: "error",
        component: "badge",
        message: "audience must be 'internal', 'client' or 'all' (got 'clent')",
        line: 3,
      },
    ]);
    expect(visibilityFindings(doc, internal, lint)).toEqual([]);
  });
});
