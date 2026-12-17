import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// These tests read the composed LaTeX instead of compiling it.
const composed = vi.hoisted(() => ({ tex: "" }));
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn((texPath: string) => {
    composed.tex = fs.readFileSync(texPath, "utf8");
    return { ok: true, log: "" };
  }),
}));

import { renderCommand } from "../../src/commands/render.js";
import type { RenderContract } from "../../src/sdk/types.js";

const E2E_FIXTURES = path.resolve(import.meta.dirname, "../../../../tests/e2e/fixtures");
// Saved before the components moved from the template to the kit.
const SNAPSHOT = path.resolve(import.meta.dirname, "../unit/__snapshots__/consulting-document.tex");
const BODY = fs
  .readFileSync(path.join(E2E_FIXTURES, "consulting-document.md"), "utf8")
  .replace(/^---\n[\s\S]*?\n---\n/, "");

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-consulting-"));
  fs.cpSync(path.join(E2E_FIXTURES, "assets"), path.join(root, "assets"), { recursive: true });
  composed.tex = "";
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

/** Runs a command with --json and returns its output and exit code. */
async function run<T>(command: () => void | Promise<void>): Promise<{ out: T; code: number }> {
  let written = "";
  let code = 0;
  const write = vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    written += String(s);
    return true;
  });
  const stopped = new Error("exit");
  const exit = vi.spyOn(process, "exit").mockImplementation((n) => {
    code = Number(n ?? 0);
    throw stopped;
  });
  try {
    await command();
  } catch (err) {
    if (err !== stopped) throw err;
  } finally {
    write.mockRestore();
    exit.mockRestore();
  }
  return { out: JSON.parse(written) as T, code };
}

/** Writes a document; without `body`, the consulting document of the e2e tests. */
function writeDoc(frontmatter: string, body = BODY): string {
  const file = path.join(root, "doc.md");
  fs.writeFileSync(file, `---\n${frontmatter}\ntitle: E2E Consulting Assessment\n---\n${body}`);
  return file;
}

const render = (file: string) =>
  run<RenderContract>(() =>
    renderCommand(undefined, undefined, file, root, path.join(root, "out.pdf"), true),
  );

describe("the consulting document", () => {
  it("keeps its LaTeX with template: consulting", async () => {
    const { out } = await render(writeDoc("template: consulting"));
    expect(out.status).toBe("ok");
    await expect(composed.tex).toMatchFileSnapshot(SNAPSHOT);
  });
});
