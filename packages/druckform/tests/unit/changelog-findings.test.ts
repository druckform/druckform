import { describe, expect, it } from "vitest";
import { changelogFindings } from "../../src/parse/changelog-findings.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { filterVisible } from "../../src/parse/visibility.js";

const run = (md: string) => changelogFindings(parseMarkdownString(md));

describe("changelogFindings", () => {
  it("errors when changelog is not a list, and only that", () => {
    const f = run("---\nchangelog: x\n---\n\n::changelog\n");
    expect(f).toEqual([
      { severity: "error", component: "changelog", message: "changelog must be a list of entries" },
    ]);
  });

  it("errors when an entry is not a map", () => {
    const f = run("---\nchangelog:\n  - version: '1'\n    change: a\n  - oops\n---\n\nx\n");
    expect(f).toHaveLength(1);
    expect(f[0]?.severity).toBe("error");
    expect(f[0]?.message).toContain("changelog entry 2");
  });

  it("errors on a missing change, naming entry and version", () => {
    const f = run("---\nchangelog:\n  - version: 1.0\n    change: a\n  - version: 1.0\n---\n\nx\n");
    expect(f.map((x) => x.message)).toEqual(["changelog entry 2 (1.0) has no 'change'"]);
  });

  it("errors on a missing version", () => {
    const f = run("---\nchangelog:\n  - change: a\n---\n\nx\n");
    expect(f.map((x) => x.message)).toEqual(["changelog entry 1 has no 'version'"]);
    expect(f[0]?.severity).toBe("error");
  });

  it("errors when change is a map", () => {
    const f = run("---\nchangelog:\n  - version: 1.0\n    change:\n      a: b\n---\n\nx\n");
    expect(f.map((x) => x.message)).toEqual(["changelog entry 1 (1.0): 'change' must be text"]);
    expect(f[0]?.severity).toBe("error");
  });

  it("warns on an unknown key", () => {
    const f = run(
      "---\nchangelog:\n  - version: 1.0\n    change: a\n    reviewer: Bob\n---\n\nx\n",
    );
    expect(f).toHaveLength(1);
    expect(f[0]?.severity).toBe("warning");
    expect(f[0]?.message).toContain("reviewer");
    expect(f[0]?.message).toContain("changelog entry 1 (1.0)");
  });

  it("warns when ::changelog is used without data", () => {
    for (const fm of ["", "---\nchangelog: []\n---\n\n"]) {
      const f = run(`${fm}::changelog\n`);
      expect(f).toHaveLength(1);
      expect(f[0]?.severity).toBe("warning");
      expect(f[0]?.component).toBe("changelog");
    }
  });

  it("is quiet for valid data", () => {
    const fm = "---\nchangelog:\n  - version: 1.0\n    date: 2026-01-01\n    change: a\n---\n\n";
    expect(run(`${fm}x\n`)).toEqual([]);
    expect(run(`${fm}::changelog\n`)).toEqual([]);
  });

  it("ignores ::changelog in hidden blocks", () => {
    const doc = parseMarkdownString(":::internal\n::changelog\n:::\n");
    const nodes = filterVisible(doc.nodes, { profile: "client", includeDrafts: false });
    expect(changelogFindings({ ...doc, nodes })).toEqual([]);
  });

  it("warns when author is a map or a list with non-strings, not for a string list", () => {
    const head = "---\nchangelog:\n  - version: 1.0\n    change: a\n    author: ";
    const msg = "changelog entry 1 (1.0): 'author' must be text or a list of text";
    for (const v of ["{x: y}", "[a, [b]]"]) {
      const f = run(`${head}${v}\n---\n\nx\n`);
      expect(f).toEqual([{ severity: "warning", component: "changelog", message: msg }]);
    }
    expect(run(`${head}[A, B]\n---\n\nx\n`)).toEqual([]);
  });

  it("warns when date is a map", () => {
    const f = run("---\nchangelog:\n  - version: 1.0\n    change: a\n    date: {x: y}\n---\n\nx\n");
    expect(f.map((x) => x.message)).toEqual([
      "changelog entry 1 (1.0): 'date' must be text or a list of text",
    ]);
  });
});
