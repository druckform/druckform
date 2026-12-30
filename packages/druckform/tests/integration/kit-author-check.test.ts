import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitCheck, kitCheckCommand, type RenderContext } from "../../src/kit/author/check.js";
import { kitNew } from "../../src/kit/author/new.js";
import { kitApprovalKey } from "../../src/sandbox/approvals.js";

// Lets a test make the template loading of the LaTeX check throw; otherwise the real loader.
const failTemplates = vi.hoisted(() => ({ on: false }));
vi.mock("../../src/template/loader.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/template/loader.js")>();
  return {
    ...real,
    loadAllTemplates: (...args: Parameters<typeof real.loadAllTemplates>) => {
      if (failTemplates.on) throw new Error("templates could not be loaded");
      return real.loadAllTemplates(...args);
    },
  };
});

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kit-author-check-"));
});
afterEach(() => {
  failTemplates.on = false;
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const NAME = "acme-kit";

/** A kit made by `kitNew`, in `<tmp>/acme-kit`. */
function newKit(): string {
  kitNew({ name: NAME, skill: false, cwd: tmp });
  return path.join(tmp, "acme-kit");
}

function editPackage(dir: string, edit: (pkg: Record<string, unknown>) => void): void {
  const file = path.join(dir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  edit(pkg);
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2));
}

/** Replaces the code component with a YAML one whose preamble loads `pkg`. */
function preambleComponent(dir: string, pkg: string): void {
  fs.rmSync(path.join(dir, "components", "acme-box.ts"));
  fs.writeFileSync(
    path.join(dir, "components", "fancy.component.yaml"),
    [
      "name: fancy",
      'description: "A fancy box."',
      "form: container",
      "params: {}",
      "slots:",
      "  children: true",
      "preamble: |",
      `  \\usepackage{${pkg}}`,
      "emits: |",
      "  {{children}}",
      "",
    ].join("\n"),
  );
}

const ok = async () => ({ code: 0, output: "" });

describe("kitCheck", () => {
  it("passes a kit made by kit new", async () => {
    const dir = newKit();
    const render = vi.fn(ok);
    const result = await kitCheck({ dir, render });
    expect(result.errors).toEqual([]);
    expect(result.rendered).toBe("ok");
    expect(render).toHaveBeenCalledOnce();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await kitCheckCommand(dir, false, { render: ok })).toBe(0);
    expect(log).toHaveBeenCalled();
  });

  it("reports a library that is not in the kit", async () => {
    const dir = newKit();
    fs.writeFileSync(
      path.join(dir, "components", "pad.ts"),
      'import pad from "left-pad";\nexport default { meta: { name: "pad" }, pad };\n',
    );
    const render = vi.fn(ok);
    const result = await kitCheck({ dir, render });
    expect(result.errors).toEqual([
      `Kit '${NAME}': components/pad.ts imports 'left-pad', which is not in the kit. Add it to "dependencies" and "bundleDependencies" in the kit's package.json, then pack or publish the kit again.`,
    ]);
    expect(render).not.toHaveBeenCalled();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await kitCheckCommand(dir, false, { render: ok })).toBe(1);
  });

  it("warns about a LaTeX package the kit does not list", async () => {
    const dir = newKit();
    preambleComponent(dir, "tikz");
    const result = await kitCheck({ dir, noRender: true });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      "Component 'fancy' loads LaTeX package 'tikz', which the kit does not list in druckform.latex.",
    ]);
    expect(result.rendered).toBe("skipped");

    editPackage(dir, (pkg) => {
      (pkg.druckform as { latex: string[] }).latex = ["tikz"];
    });
    expect((await kitCheck({ dir, noRender: true })).warnings).toEqual([]);
  });

  it("does not warn about a package the druckform image warms", async () => {
    const dir = newKit();
    preambleComponent(dir, "xcolor");
    expect((await kitCheck({ dir, noRender: true })).warnings).toEqual([]);
  });

  it("warns about a production dependency that is not bundled", async () => {
    const dir = newKit();
    preambleComponent(dir, "xcolor");
    editPackage(dir, (pkg) => {
      pkg.dependencies = { "left-pad": "^1.3.0", "right-pad": "^1.0.0" };
      pkg.bundleDependencies = ["right-pad"];
    });
    const { warnings } = await kitCheck({ dir, noRender: true });
    expect(warnings).toEqual([
      "Dependency 'left-pad' is not in bundleDependencies: publish with druck kit pack, or add it to bundleDependencies.",
    ]);
  });

  it("renders the example in a temporary project and home, then removes both", async () => {
    const dir = newKit();
    editPackage(dir, (pkg) => {
      (pkg.druckform as { permissions: unknown }).permissions = { network: true };
    });
    let seen: RenderContext | undefined;
    const files: Record<string, string> = {};
    const render = vi.fn(async (ctx: RenderContext) => {
      seen = ctx;
      files.yaml = fs.readFileSync(path.join(ctx.project, "druckform.yaml"), "utf8");
      files.approvals = fs.readFileSync(path.join(ctx.home, "approvals.yaml"), "utf8");
      files.doc = fs.readFileSync(ctx.doc, "utf8");
      files.lock = fs.readFileSync(path.join(ctx.project, "druckform.lock"), "utf8");
      return { code: 0, output: "" };
    });
    const result = await kitCheck({ dir, render });
    expect(result).toMatchObject({ errors: [], rendered: "ok" });
    if (seen === undefined) throw new Error("render was not called");
    expect(files.yaml).toContain(`file:${dir}`);
    expect(files.lock).toContain(NAME);
    const approvals = (await import("js-yaml")).load(files.approvals) as {
      kits: Record<string, Record<string, unknown>>;
    };
    const key = kitApprovalKey(NAME, `file:${fs.realpathSync(dir)}`);
    expect(Object.keys(approvals.kits)).toEqual([key]);
    expect(approvals.kits[key]).toMatchObject({ network: true });
    expect(files.doc).toBe(fs.readFileSync(path.join(dir, "example.md"), "utf8"));
    expect(path.dirname(seen.doc)).toBe(seen.project);
    expect(path.dirname(seen.out)).toBe(seen.project);
    expect(fs.existsSync(seen.project)).toBe(false);
    expect(fs.existsSync(seen.home)).toBe(false);
  });

  it("reports a failed render as an error", async () => {
    const dir = newKit();
    const denial = "Kit 'acme-kit' tried to use the network, which it did not declare.";
    const output = [
      "druck: engine=auto → local",
      "  ✓ tectonic       /usr/bin/tectonic",
      "project: /tmp/x/druckform.yaml",
      "Profile: client (default) · drafts: hidden",
      `✗ ${denial}`,
      "",
    ].join("\n");
    const result = await kitCheck({ dir, render: async () => ({ code: 1, output }) });
    expect(result.rendered).toBe("failed");
    expect(result.errors).toEqual([`example.md did not render: ✗ ${denial}`]);
  });

  it("skips the render when neither render tools nor Docker are there", async () => {
    const dir = newKit();
    preambleComponent(dir, "xcolor");
    const result = await kitCheck({
      dir,
      render: async () => ({
        code: 127,
        output:
          "druck: 'docker' not found — install Docker, or set DRUCK_ENGINE=local and install the render tools.\n",
      }),
    });
    expect(result.errors).toEqual([]);
    expect(result.rendered).toBe("skipped");
    expect(result.warnings).toEqual([
      "The example was not rendered: 'docker' not found — install Docker, or set DRUCK_ENGINE=local and install the render tools.",
    ]);
  });

  it("renders a kit with code components through Docker below Node 26", async () => {
    const dir = newKit();
    const render = vi.fn(async (_ctx: RenderContext) => ({ code: 0, output: "" }));
    const result = await kitCheck({ dir, render, nodeMajor: 24 });
    expect(result).toMatchObject({ errors: [], rendered: "ok" });
    expect(render.mock.calls[0]?.[0].engine).toBe("docker");
  });

  it("keeps the usual engine for a kit with code components on Node 26", async () => {
    const dir = newKit();
    const render = vi.fn(async (_ctx: RenderContext) => ({ code: 0, output: "" }));
    await kitCheck({ dir, render, nodeMajor: 26 });
    expect(render.mock.calls[0]?.[0].engine).toBeUndefined();
  });

  it("keeps the usual engine for a kit without code below Node 26", async () => {
    const dir = newKit();
    preambleComponent(dir, "xcolor");
    const render = vi.fn(async (_ctx: RenderContext) => ({ code: 0, output: "" }));
    await kitCheck({ dir, render, nodeMajor: 24 });
    expect(render.mock.calls[0]?.[0].engine).toBeUndefined();
  });

  it("skips the render of a kit with code components below Node 26 without Docker", async () => {
    const dir = newKit();
    const result = await kitCheck({
      dir,
      nodeMajor: 24,
      render: async () => ({
        code: 127,
        output:
          "druck: 'docker' not found — install Docker, or set DRUCK_ENGINE=local and install the render tools.\n",
      }),
    });
    expect(result.errors).toEqual([]);
    expect(result.rendered).toBe("skipped");
    expect(result.warnings).toContain(
      "The example was not rendered: kits with code components need Node 26 or later, or Docker.",
    );
  });

  it("reports a kit folder with an invalid package.json as an error", async () => {
    const dir = newKit();
    fs.writeFileSync(path.join(dir, "package.json"), "{ not json");
    const report = await kitCheck({ dir, noRender: true });
    expect(report.errors).not.toEqual([]);
  });

  it("reports a failure to set up the LaTeX check as an error", async () => {
    const dir = newKit();
    preambleComponent(dir, "xcolor");
    failTemplates.on = true;
    const report = await kitCheck({ dir, noRender: true });
    expect(report.errors).toEqual(["templates could not be loaded"]);
  });

  it("skips the render without example.md", async () => {
    const dir = newKit();
    fs.rmSync(path.join(dir, "example.md"));
    const render = vi.fn(ok);
    const result = await kitCheck({ dir, render });
    expect(result).toMatchObject({ errors: [], rendered: "skipped" });
    expect(render).not.toHaveBeenCalled();
  });
});

describe("kitCheckCommand", () => {
  it("prints errors and warnings as JSON", async () => {
    const dir = newKit();
    preambleComponent(dir, "tikz");
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const code = await kitCheckCommand(dir, true, { render: ok });
    expect(code).toBe(0);
    const printed = out.mock.calls.map((c) => String(c[0])).join("");
    expect(JSON.parse(printed)).toEqual({
      errors: [],
      warnings: [
        "Component 'fancy' loads LaTeX package 'tikz', which the kit does not list in druckform.latex.",
      ],
    });
  });

  it("runs from the CLI and exits 1 on an error", () => {
    const dir = newKit();
    editPackage(dir, (pkg) => {
      (pkg.druckform as { versions: string[] }).versions = ["0.1"];
    });
    fs.rmSync(path.join(dir, "example.md"));
    const cli = path.resolve(import.meta.dirname, "../../dist/cli.js");
    const res = spawnSync(process.execPath, [cli, "kit", "check", dir, "--json"], {
      cwd: tmp,
      encoding: "utf8",
      env: { ...process.env, DRUCKFORM_HOME: tmp },
    });
    expect(res.status).toBe(1);
    const { errors, warnings } = JSON.parse(res.stdout);
    expect(errors).toHaveLength(1);
    expect(warnings).toEqual([]);
  });
});
