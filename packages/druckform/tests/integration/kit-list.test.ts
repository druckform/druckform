import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitListCommand } from "../../src/commands/kit-list.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import type { KitsContract } from "../../src/sdk/types.js";
import { addConsultingKit, consultingKitDir } from "../helpers/consulting-kit.js";
import { componentYaml, writeKit } from "../helpers/temp-kit.js";

const FIXTURE_KITS = path.resolve(import.meta.dirname, "../fixtures/kits");

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-kit-list-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

/** What the command prints and its exit code. */
function run(
  json: boolean,
  kitDirs?: string[],
  cwd?: string,
): { out: string; err: string; code: number } {
  const result = { out: "", err: "", code: 0 };
  vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    result.out += String(s);
    return true;
  });
  vi.spyOn(console, "log").mockImplementation((s) => {
    result.out += `${s}\n`;
  });
  vi.spyOn(console, "error").mockImplementation((s) => {
    result.err += `${s}\n`;
  });
  const stopped = new Error("exit");
  vi.spyOn(process, "exit").mockImplementation((n) => {
    result.code = Number(n ?? 0);
    throw stopped;
  });
  try {
    kitListCommand(json, { ...(kitDirs ? { kitDirs } : {}), ...(cwd ? { cwd } : {}) });
  } catch (err) {
    if (err !== stopped) throw err;
  } finally {
    vi.restoreAllMocks();
  }
  return result;
}

describe("druck kit list", () => {
  it("--json in a clean home lists no kit", () => {
    const { out, code } = run(true);
    expect(code).toBe(0);
    expect(JSON.parse(out) as KitsContract).toEqual({ schemaVersion: "1", kits: [] });
  });

  it("--json lists the consulting kit as installed once it is added", async () => {
    // A home of its own: the other tests see no kit added.
    const testHome = process.env.DRUCKFORM_HOME;
    process.env.DRUCKFORM_HOME = path.join(root, "home");
    let listed: { out: string; code: number };
    try {
      await addConsultingKit({ global: true, cwd: root });
      listed = run(true);
    } finally {
      process.env.DRUCKFORM_HOME = testHome;
    }
    const { out, code } = listed;
    expect(code).toBe(0);
    expect(JSON.parse(out) as KitsContract).toEqual({
      schemaVersion: "1",
      kits: [
        {
          name: "@druckform/consulting-kit",
          shortName: "consulting",
          description: expect.stringContaining("findings"),
          components: [
            "appendix",
            "evidence",
            "exec-summary",
            "finding",
            "findings-summary",
            "impact",
            "recommendation",
          ],
          templates: [],
          source: `file:${consultingKitDir()}`,
          version: "1.0.0",
          cachedAt: null,
          permissions: NO_PERMISSIONS,
          approved: true,
        },
      ],
    });
  });

  it("lists templates by the address a document uses, and leaves out what a kit lacks", () => {
    writeKit(root, "plain", "@acme/plain-kit", {
      "components/box.component.yaml": componentYaml("box"),
    });
    const { kits } = JSON.parse(run(true, [root, FIXTURE_KITS]).out) as KitsContract;
    expect(kits.map((k) => k.name)).toEqual([
      "@acme/plain-kit",
      "@fixture/alpha-kit",
      "@fixture/beta-kit",
      "@fixture/styled-kit",
    ]);
    expect(kits[0]).toEqual({
      name: "@acme/plain-kit",
      components: ["box"],
      templates: [],
      source: "bundled",
      version: null,
      cachedAt: null,
      permissions: NO_PERMISSIONS,
      approved: true,
    });
    expect(kits[1]?.templates).toEqual(["@fixture/alpha-kit", "@fixture/alpha-kit/letter"]);
  });

  it("prints one line per kit with the name that use: takes", () => {
    const name = "@druckform/plain-kit";
    writeKit(root, "plain", name, {
      "package.json": JSON.stringify({ name, description: "Plain things." }),
      "components/box.component.yaml": componentYaml("box"),
    });
    const { out } = run(false, [root, FIXTURE_KITS]);
    const lines = out.trimEnd().split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("  plain (@druckform/plain-kit) — Plain things.");
    expect(lines[1]).toMatch(/^ {2}@fixture\/alpha-kit\b/);
  });

  it("says so when there are no kits", () => {
    expect(run(false, [root]).out).toBe("No kits are available.\n");
  });

  it("reports a kit that cannot be read", () => {
    writeKit(root, "bad", "@acme/bad-kit", { "kit.yaml": "page: {}\n" });
    const json = run(true, [root]);
    expect(json.code).toBe(1);
    expect(JSON.parse(json.out)).toMatchObject({
      schemaVersion: "1",
      kits: [],
      error: {
        summary: expect.stringContaining("@acme/bad-kit"),
        findings: [{ severity: "error" }],
      },
    });
    const plain = run(false, [root]);
    expect(plain.code).toBe(1);
    expect(plain.err).toContain("@acme/bad-kit");
  });

  it("notes a user-wide kit the project uses that is not installed, and lists the rest", () => {
    const proj = path.join(root, "proj");
    fs.mkdirSync(proj);
    fs.writeFileSync(path.join(proj, "druckform.yaml"), 'kits:\n  "@acme/x-kit": user\n');
    const note =
      "The project uses '@acme/x-kit' from your own kits, but it is not installed. Install it with druck kit add -g @acme/x-kit, or through the skill that provides it.";
    const text = run(false, undefined, proj);
    expect(text.code).toBe(0);
    expect(text.out).toBe("No kits are available.\n");
    expect(text.err).toContain(note);
    const json = run(true, undefined, proj);
    expect(json.code).toBe(0);
    const contract = JSON.parse(json.out) as KitsContract;
    expect(contract.kits).toEqual([]);
    expect(contract.notes).toEqual([note]);
  });
});
