import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitNew } from "../../src/kit/author/new.js";
import { kitPack } from "../../src/kit/author/pack.js";
import { BUNDLED_PLUGIN_SKILL_DIR } from "../../src/kit/author/plugin.js";
import { checkKit } from "../../src/kit/install/check.js";
import { makeWritable } from "../helpers/installed-kit.js";

// Lets a test act as a druckform whose bundled skill is missing; otherwise the real check.
const skillMissing = vi.hoisted(() => ({ on: false }));
vi.mock("../../src/kit/author/plugin.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/kit/author/plugin.js")>();
  return {
    ...real,
    checkBundledSkill: () => {
      if (skillMissing.on) throw new Error("druckform's skill is missing from /nowhere.");
      real.checkBundledSkill();
    },
  };
});

const NAME = "@acme/report-kit";
/** Spawning the CLI is slow when the whole suite runs in parallel. */
const CLI_BUDGET = 120_000;
const CLI = path.resolve(import.meta.dirname, "../../dist/cli.js");

let root: string;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-plugin-")));
  process.env.DRUCKFORM_HOME = path.join(root, "home");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  skillMissing.on = false;
  vi.restoreAllMocks();
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  makeWritable(root);
  fs.rmSync(root, { recursive: true, force: true });
});

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

function writeJson(file: string, value: unknown): void {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function druck(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, DRUCKFORM_HOME: path.join(root, "home") },
    timeout: CLI_BUDGET - 10_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("druck kit new --plugin", () => {
  it("creates a plugin around the kit that depends on the druckform plugin", {
    timeout: CLI_BUDGET,
  }, async () => {
    const result = druck(["kit", "new", NAME, "--plugin"]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    const dir = path.join(root, "report-kit");

    const plugin = readJson(path.join(dir, ".claude-plugin", "plugin.json"));
    expect(plugin).toMatchObject({
      name: "report",
      version: "0.1.0",
      dependencies: [{ name: "druckform", marketplace: "druckform" }],
    });
    expect(typeof plugin.description).toBe("string");

    const market = readJson(path.join(dir, ".claude-plugin", "marketplace.json"));
    expect(market).toMatchObject({
      name: "report",
      owner: { name: "report" },
      allowCrossMarketplaceDependenciesOn: ["druckform"],
    });
    expect(market.description).toContain("druckform/druckform");
    expect(market.plugins).toEqual([
      expect.objectContaining({ name: "report", source: "./", version: "0.1.0" }),
    ]);

    const skill = fs.readFileSync(path.join(dir, "skills", "report", "SKILL.md"), "utf8");
    expect(skill).toContain("name: report");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code fills in the variable.
    expect(skill).toContain("druck kit add -g file:${CLAUDE_PLUGIN_ROOT}/kit.tgz");
    expect(skill).toContain("druck approve");
    expect(skill).toContain("## Company rules");
    expect(fs.existsSync(path.join(dir, "skills", "druckform"))).toBe(false);

    expect(readJson(path.join(dir, "kit", "package.json")).name).toBe(NAME);
    await checkKit(path.join(dir, "kit"), NAME);
  });

  it("copies druckform's skill and leaves out the dependency with --standalone", () => {
    const dir = path.join(root, "plugin");
    kitNew({ name: NAME, dir, skill: false, plugin: true, standalone: true, cwd: root });
    const plugin = readJson(path.join(dir, ".claude-plugin", "plugin.json"));
    expect(plugin).not.toHaveProperty("dependencies");
    const market = readJson(path.join(dir, ".claude-plugin", "marketplace.json"));
    expect(market).not.toHaveProperty("allowCrossMarketplaceDependenciesOn");
    expect(fs.readFileSync(path.join(dir, "skills", "druckform", "SKILL.md"), "utf8")).toBe(
      fs.readFileSync(path.join(BUNDLED_PLUGIN_SKILL_DIR, "SKILL.md"), "utf8"),
    );
    expect(fs.existsSync(path.join(dir, "skills", "report", "SKILL.md"))).toBe(true);
  });

  it("refuses --plugin with --skill, and --standalone without --plugin, creating nothing", {
    timeout: CLI_BUDGET,
  }, () => {
    const both = druck(["kit", "new", NAME, "--plugin", "--skill"]);
    expect(both.status).toBe(1);
    expect(both.stderr.trim()).toBe("Use --plugin or --skill, not both.");
    const alone = druck(["kit", "new", NAME, "--standalone"]);
    expect(alone.status).toBe(1);
    expect(alone.stderr.trim()).toBe("--standalone needs --plugin.");
    expect(fs.existsSync(path.join(root, "report-kit"))).toBe(false);
  });
});

describe("druck kit pack --plugin", () => {
  function newPlugin(standalone: boolean): string {
    const dir = path.join(root, "plugin");
    kitNew({ name: NAME, dir, skill: false, plugin: true, standalone, cwd: root });
    const kitPkg = path.join(dir, "kit", "package.json");
    writeJson(kitPkg, { ...readJson(kitPkg), version: "1.2.3" });
    return dir;
  }

  it("writes kit.tgz and moves the plugin's versions to the kit's, keeping other fields", async () => {
    const dir = newPlugin(false);
    const pluginFile = path.join(dir, ".claude-plugin", "plugin.json");
    writeJson(pluginFile, {
      ...readJson(pluginFile),
      author: { name: "Acme", email: "docs@acme.example" },
      "x-unknown": { keep: true },
    });

    const result = await kitPack({ dir: root, plugin: dir });
    expect(result.file).toBe(path.join(dir, "kit.tgz"));
    expect(fs.existsSync(result.file)).toBe(true);

    const plugin = readJson(pluginFile);
    expect(plugin.version).toBe("1.2.3");
    expect(plugin.author).toEqual({ name: "Acme", email: "docs@acme.example" });
    expect(plugin["x-unknown"]).toEqual({ keep: true });
    expect(plugin.dependencies).toEqual([{ name: "druckform", marketplace: "druckform" }]);
    const market = readJson(path.join(dir, ".claude-plugin", "marketplace.json"));
    expect((market.plugins as { version: string }[])[0]?.version).toBe("1.2.3");
    expect(fs.existsSync(path.join(dir, "skills", "druckform"))).toBe(false);
  });

  it("replaces skills/druckform with the bundled copy in a standalone plugin", async () => {
    const dir = newPlugin(true);
    const junk = path.join(dir, "skills", "druckform", "junk.md");
    fs.writeFileSync(junk, "old");
    fs.writeFileSync(path.join(dir, "skills", "druckform", "SKILL.md"), "edited");

    await kitPack({ dir: root, plugin: dir });
    expect(fs.existsSync(junk)).toBe(false);
    expect(fs.readFileSync(path.join(dir, "skills", "druckform", "SKILL.md"), "utf8")).toBe(
      fs.readFileSync(path.join(BUNDLED_PLUGIN_SKILL_DIR, "SKILL.md"), "utf8"),
    );
    expect(readJson(path.join(dir, ".claude-plugin", "plugin.json")).version).toBe("1.2.3");
  });

  it("changes nothing in a standalone plugin when druckform's skill is missing", async () => {
    const dir = newPlugin(true);
    const pluginFile = path.join(dir, ".claude-plugin", "plugin.json");
    const before = fs.readFileSync(pluginFile, "utf8");
    skillMissing.on = true;
    await expect(kitPack({ dir: root, plugin: dir })).rejects.toThrow(
      "druckform's skill is missing",
    );
    expect(fs.existsSync(path.join(dir, "kit.tgz"))).toBe(false);
    expect(fs.readFileSync(pluginFile, "utf8")).toBe(before);
  });

  it("packs a plugin that depends on druckform when druckform's skill is missing", async () => {
    const dir = newPlugin(false);
    skillMissing.on = true;
    const result = await kitPack({ dir: root, plugin: dir });
    expect(fs.existsSync(result.file)).toBe(true);
  });

  it("refuses a folder without .claude-plugin/plugin.json", async () => {
    const dir = path.join(root, "not-a-plugin");
    fs.mkdirSync(dir);
    await expect(kitPack({ dir: root, plugin: dir })).rejects.toThrow(
      `${dir} is not a plugin: .claude-plugin/plugin.json is missing.`,
    );
  });

  it("refuses --plugin with --out or --skill", async () => {
    const dir = newPlugin(false);
    await expect(kitPack({ dir: root, plugin: dir, skill: root })).rejects.toThrow(
      "Use --plugin without --out or --skill.",
    );
    await expect(
      kitPack({ dir: root, plugin: dir, out: path.join(root, "a.tgz") }),
    ).rejects.toThrow("Use --plugin without --out or --skill.");
  });

  it("packs a plugin from the CLI", { timeout: CLI_BUDGET }, () => {
    const dir = newPlugin(false);
    const result = druck(["kit", "pack", "--plugin", dir]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(path.join(dir, "kit.tgz"));
    expect(readJson(path.join(dir, ".claude-plugin", "plugin.json")).version).toBe("1.2.3");
  });
});
