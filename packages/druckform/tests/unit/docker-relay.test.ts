import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildDockerArgs,
  collectMountDirs,
  defaultImage,
  relayToDocker,
  stripEngineFlag,
} from "../../src/engine/docker-relay.js";

describe("stripEngineFlag", () => {
  it("removes --engine <val> and --engine=<val>", () => {
    expect(stripEngineFlag(["render", "--engine", "docker", "--in", "d.md"])).toEqual([
      "render",
      "--in",
      "d.md",
    ]);
    expect(stripEngineFlag(["render", "--engine=local", "--out", "o.pdf"])).toEqual([
      "render",
      "--out",
      "o.pdf",
    ]);
  });
});

describe("defaultImage", () => {
  it("targets ghcr.io/druckform/druckform at the package version", () => {
    expect(defaultImage()).toMatch(/^ghcr\.io\/druckform\/druckform:\d+\.\d+\.\d+/);
  });
});

describe("collectMountDirs", () => {
  it("mounts cwd, file parents, and dir paths (deduped, absolute)", () => {
    const cwd = "/work/proj";
    const dirs = collectMountDirs({
      cwd,
      in: "doc.md", // → parent /work/proj (== cwd)
      out: "out/x.pdf", // → parent /work/proj/out
      style: "/etc/styles/s.yaml", // → parent /etc/styles
      assets: "assets", // dir → /work/proj/assets
      templatesDir: "/opt/tpl", // dir → /opt/tpl
    });
    expect(dirs).toContain("/work/proj");
    expect(dirs).toContain("/work/proj/out");
    expect(dirs).toContain("/etc/styles");
    expect(dirs).toContain("/work/proj/assets");
    expect(dirs).toContain("/opt/tpl");
    expect(new Set(dirs).size).toBe(dirs.length); // deduped
  });

  it("mounts the parent directory of each extra file", () => {
    const dirs = collectMountDirs({
      cwd: "/work/proj",
      in: "doc.md",
      extraFiles: ["/x/shared dir/g.yaml"],
    });
    expect(dirs).toContain("/x/shared dir");
  });

  it("mounts each extra folder once", () => {
    const extraDirs = ["/work/proj", "/x/brand"];
    expect(collectMountDirs({ cwd: "/work/proj", extraDirs })).toEqual(extraDirs);
  });
});

describe("buildDockerArgs", () => {
  it("builds docker run with identity mounts, -w, env, image, passthrough", () => {
    const args = buildDockerArgs({
      passthrough: ["render", "--in", "doc.md", "--out", "o.pdf"],
      cwd: "/work/proj",
      mountDirs: ["/work/proj", "/etc/styles"],
      templatesDir: "/opt/tpl",
      image: "ghcr.io/druckform/druckform:0.1.0",
    });
    expect(args.slice(0, 4)).toEqual(["run", "--rm", "-w", "/work/proj"]);
    expect(args.join(" ")).toContain("-e DRUCK_ENGINE=local");
    expect(args).toContain("-v");
    expect(args.join(" ")).toContain("/work/proj:/work/proj");
    expect(args.join(" ")).toContain("/etc/styles:/etc/styles");
    expect(args.join(" ")).toContain("-e DRUCKFORM_TEMPLATES_DIR=/opt/tpl");
    const imgIdx = args.indexOf("ghcr.io/druckform/druckform:0.1.0");
    expect(imgIdx).toBeGreaterThan(0);
    expect(args.slice(imgIdx + 1)).toEqual(["render", "--in", "doc.md", "--out", "o.pdf"]);
  });
  it("omits the -e flag when no templatesDir", () => {
    const args = buildDockerArgs({
      passthrough: ["render"],
      cwd: "/w",
      mountDirs: ["/w"],
      image: "img",
    });
    expect(args.join(" ")).not.toContain("DRUCKFORM_TEMPLATES_DIR");
    // The engine pin is unconditional — it prevents a recursive relay, which has
    // nothing to do with whether a templates dir was supplied.
    expect(args.join(" ")).toContain("-e DRUCK_ENGINE=local");
  });
  it("inserts --platform right after run when platform is set", () => {
    const args = buildDockerArgs({
      passthrough: ["render"],
      cwd: "/w",
      mountDirs: ["/w"],
      image: "img",
      platform: "linux/amd64",
    });
    expect(args.slice(0, 3)).toEqual(["run", "--platform", "linux/amd64"]);
    // still a valid run invocation
    expect(args).toContain("--rm");
    expect(args.indexOf("--rm")).toBeGreaterThan(args.indexOf("--platform"));
  });
  it("omits --platform when not set", () => {
    const args = buildDockerArgs({
      passthrough: ["render"],
      cwd: "/w",
      mountDirs: ["/w"],
      image: "img",
    });
    expect(args).not.toContain("--platform");
  });
});

describe("buildDockerArgs with approvals and kits", () => {
  const base = { passthrough: ["render"], cwd: "/w", mountDirs: ["/w"], image: "img" };
  const mounts = (args: string[]) => args.filter((_, i) => args[i - 1] === "-v");
  const envs = (args: string[]) => args.filter((_, i) => args[i - 1] === "-e");
  let home: string;

  beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "relay-home-")));
  });
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  it("tells the container where the druckform home is", () => {
    const args = buildDockerArgs({ ...base, druckformHome: "/h" });
    expect(envs(args)).toContain("DRUCKFORM_HOME=/h");
    expect(args.indexOf("DRUCKFORM_HOME=/h")).toBeLessThan(args.indexOf("img"));
  });

  it("mounts the approvals file read-only at the same path when it exists", () => {
    const file = path.join(home, "approvals.yaml");
    fs.writeFileSync(file, "projects: {}\n");
    const args = buildDockerArgs({ ...base, druckformHome: home, approvalsFile: file });
    expect(mounts(args)).toContain(`${file}:${file}:ro`);
    expect(args.join(" ")).not.toContain("/root/.druckform");
    expect(args.indexOf(`${file}:${file}:ro`)).toBeLessThan(args.indexOf("img"));
  });

  it("mounts no approvals file when it does not exist", () => {
    const file = path.join(home, "approvals.yaml");
    const args = buildDockerArgs({ ...base, approvalsFile: file });
    expect(args.join(" ")).not.toContain("approvals.yaml");
  });

  it("mounts read-only folders, and read-only files that exist, at the same path", () => {
    const cache = path.join(home, "kits", "@acme", "kit", "1.0.0-abc-def");
    const list = path.join(home, "kits.yaml");
    fs.writeFileSync(list, "kits: {}\n");
    const args = buildDockerArgs({
      ...base,
      readOnlyDirs: [cache],
      readOnlyFiles: [list, path.join(home, "kits.lock")],
    });
    expect(mounts(args)).toEqual(["/w:/w", `${cache}:${cache}:ro`, `${list}:${list}:ro`]);
  });

  it("passes each approved env name as -e NAME, without its value", () => {
    const args = buildDockerArgs({ ...base, envNames: ["API_KEY", "ACME_TOKEN"] });
    expect(envs(args)).toEqual(["DRUCK_ENGINE=local", "API_KEY", "ACME_TOKEN"]);
    expect(args.indexOf("ACME_TOKEN")).toBeLessThan(args.indexOf("img"));
  });
});

describe("relayToDocker", () => {
  it("returns the docker exit code", () => {
    const spawn = (() => ({ status: 3 })) as never;
    expect(
      relayToDocker({ passthrough: ["render"], cwd: "/w", mountDirs: ["/w"], image: "img" }, spawn),
    ).toBe(3);
  });
  it("returns 127 with a clear message when docker is missing", () => {
    const spawn = (() => ({ error: Object.assign(new Error("x"), { code: "ENOENT" }) })) as never;
    expect(
      relayToDocker({ passthrough: ["render"], cwd: "/w", mountDirs: ["/w"], image: "img" }, spawn),
    ).toBe(127);
  });
});
