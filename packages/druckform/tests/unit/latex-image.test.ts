import crypto from "node:crypto";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultImage } from "../../src/engine/docker-relay.js";
import {
  baseImage,
  findLatexImage,
  latexImageName,
  type ProcResult,
  type ProcRunner,
  packageSet,
  prepareLatexImage,
  warmLocalTectonic,
  warmTex,
} from "../../src/kit/latex-image.js";
import type { KitEntry } from "../../src/kit/loader.js";

function kit(name: string, latex: string[]): KitEntry {
  return { name, latex } as unknown as KitEntry;
}

interface Call {
  cmd: string;
  args: string[];
  cwd?: string | undefined;
  /** For `docker build`: the files of the build context at call time. */
  context?: Record<string, string>;
}

const OK: ProcResult = { status: 0, stdout: "", stderr: "" };
const FAIL: ProcResult = { status: 1, stdout: "", stderr: "failed\nmore" };
const enoent = (): ProcResult => ({
  status: null,
  stdout: "",
  stderr: "",
  error: Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }),
});

function readDir(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fs.readdirSync(dir)) out[f] = fs.readFileSync(`${dir}/${f}`, "utf8");
  return out;
}

/** A runner that records every call and answers through `answer`. */
function fakeRunner(answer: (call: Call) => ProcResult): { run: ProcRunner; calls: Call[] } {
  const calls: Call[] = [];
  const run: ProcRunner = (cmd, args, opts) => {
    const call: Call = { cmd, args, cwd: opts?.cwd };
    if (cmd === "docker" && args[0] === "build") call.context = readDir(args.at(-1) ?? "");
    if (cmd === "tectonic" && opts?.cwd) call.context = readDir(opts.cwd);
    calls.push(call);
    return answer(call);
  };
  return { run, calls };
}

const BASE = "example/druckform:test";
const BASE_ID = "sha256:abc";
const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  DRUCK_DOCKER_IMAGE: BASE,
  ...extra,
});

/** Answers docker info and the base inspect; `derived` says whether the derived image exists. */
function dockerAnswer(build: (call: Call) => ProcResult, derived = false) {
  return (call: Call): ProcResult => {
    const a = call.args;
    if (a[0] === "info") return OK;
    if (a[0] === "image" && a[1] === "inspect" && a[2] === "--format") {
      return a[4] === BASE ? { status: 0, stdout: `${BASE_ID}\n`, stderr: "" } : FAIL;
    }
    if (a[0] === "image" && a[1] === "inspect") return derived ? OK : FAIL;
    if (a[0] === "build") return build(call);
    if (a[0] === "image" && a[1] === "rm") return OK;
    throw new Error(`unexpected call: ${call.cmd} ${a.join(" ")}`);
  };
}

const tagOf = (call: Call): string => call.args[call.args.indexOf("-t") + 1] ?? "";

describe("packageSet", () => {
  it("is sorted, unique and leaves out the packages the image already warms", () => {
    expect(packageSet([kit("a", ["tikz", "siunitx"]), kit("b", ["tikz", "fontspec"])])).toEqual([
      "siunitx",
      "tikz",
    ]);
  });
});

describe("baseImage", () => {
  it("uses DRUCK_DOCKER_IMAGE, else the default image", () => {
    expect(baseImage({ DRUCK_DOCKER_IMAGE: "x/y:1" })).toBe("x/y:1");
    expect(baseImage({})).toBe(defaultImage());
  });
});

describe("latexImageName", () => {
  it("hashes the base ID and the sorted packages", () => {
    const hex = crypto
      .createHash("sha256")
      .update("sha256:abc\npgfplots\ntikz")
      .digest("hex")
      .slice(0, 16);
    expect(latexImageName("sha256:abc", ["pgfplots", "tikz"])).toBe(`druckform-latex:${hex}`);
  });

  it("does not depend on the order of the kits", () => {
    const one = packageSet([kit("a", ["tikz"]), kit("b", ["siunitx"])]);
    const two = packageSet([kit("b", ["siunitx"]), kit("a", ["tikz"])]);
    expect(latexImageName(BASE_ID, one)).toBe(latexImageName(BASE_ID, two));
  });
});

describe("warmTex", () => {
  it("loads each package in a one-line document", () => {
    expect(warmTex(["tikz"])).toBe(
      "\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}\n.\n\\end{document}\n",
    );
  });

  it("has a non-empty body, so Tectonic produces output", () => {
    const tex = warmTex(["tikz", "siunitx"]);
    const body = tex.slice(
      tex.indexOf("\\begin{document}") + "\\begin{document}".length,
      tex.indexOf("\\end{document}"),
    );
    expect(body.trim()).not.toBe("");
  });
});

describe("prepareLatexImage", () => {
  const kits = [kit("@x/a-kit", ["tikz", "siunitx"])];

  it("does nothing for an empty package set", () => {
    const { run, calls } = fakeRunner(() => OK);
    expect(prepareLatexImage([kit("a", ["fontspec"])], { env: env(), run })).toEqual({
      kind: "none",
    });
    expect(calls).toEqual([]);
  });

  it("reports no-docker when docker info fails", () => {
    const { run, calls } = fakeRunner(() => FAIL);
    expect(prepareLatexImage(kits, { env: env(), run })).toEqual({ kind: "no-docker" });
    expect(calls).toHaveLength(1);
  });

  it("reports no-docker when docker is not installed", () => {
    const { run, calls } = fakeRunner(enoent);
    expect(prepareLatexImage(kits, { env: env(), run })).toEqual({ kind: "no-docker" });
    expect(calls).toHaveLength(1);
  });

  it("reports no-base without pulling when the base image is missing", () => {
    const { run, calls } = fakeRunner((c) => (c.args[0] === "info" ? OK : FAIL));
    expect(prepareLatexImage(kits, { env: env(), run })).toEqual({ kind: "no-base", base: BASE });
    expect(calls.map((c) => c.args.join(" "))).toEqual([
      "info",
      `image inspect --format {{.Id}} ${BASE}`,
    ]);
    expect(calls.some((c) => c.args.includes("pull"))).toBe(false);
  });

  it("reports exists when the derived image is already there", () => {
    const { run, calls } = fakeRunner(dockerAnswer(() => FAIL, true));
    const image = latexImageName(BASE_ID, ["siunitx", "tikz"]);
    expect(prepareLatexImage(kits, { env: env(), run })).toEqual({ kind: "exists", image });
    expect(calls.at(-1)?.args).toEqual(["image", "inspect", image]);
    expect(calls.some((c) => c.args[0] === "build")).toBe(false);
  });

  it("builds the image from a context holding only the generated files", () => {
    const { run, calls } = fakeRunner(dockerAnswer(() => OK));
    const image = latexImageName(BASE_ID, ["siunitx", "tikz"]);
    expect(prepareLatexImage(kits, { env: env(), run })).toEqual({
      kind: "built",
      image,
      failed: [],
    });
    const builds = calls.filter((c) => c.args[0] === "build");
    expect(builds).toHaveLength(1);
    const build = builds[0] as Call;
    const context = build.args.at(-1) ?? "";
    expect(build.args).toEqual([
      "build",
      "-t",
      image,
      "--label",
      `org.druckform.base=${BASE}`,
      "--label",
      "org.druckform.packages=siunitx,tikz",
      context,
    ]);
    expect(build.context).toEqual({
      Dockerfile: `FROM ${BASE}\nCOPY warm.tex /tmp/warm.tex\nRUN cd /tmp && tectonic --untrusted warm.tex && rm -f warm.tex warm.pdf\n`,
      "warm.tex": warmTex(["siunitx", "tikz"]),
    });
    expect(fs.existsSync(context)).toBe(false);
  });

  it("passes DRUCK_DOCKER_PLATFORM as --platform", () => {
    const { run, calls } = fakeRunner(dockerAnswer(() => OK));
    prepareLatexImage(kits, { env: env({ DRUCK_DOCKER_PLATFORM: "linux/amd64" }), run });
    const build = calls.find((c) => c.args[0] === "build") as Call;
    expect(build.args.slice(0, 3)).toEqual(["build", "--platform", "linux/amd64"]);
  });

  it("warms each package alone when the combined build fails and leaves out the failing ones", () => {
    const fallbackKits = [kit("@x/a-kit", ["tikz", "badpkg"]), kit("@x/b-kit", ["siunitx"])];
    const image = latexImageName(BASE_ID, ["badpkg", "siunitx", "tikz"]);
    const { run, calls } = fakeRunner(
      dockerAnswer((c) => {
        const tex = c.context?.["warm.tex"] ?? "";
        return tex.includes("{badpkg}") ? FAIL : OK;
      }),
    );
    expect(prepareLatexImage(fallbackKits, { env: env(), run })).toEqual({
      kind: "built",
      image,
      failed: ["badpkg"],
    });
    const builds = calls.filter((c) => c.args[0] === "build");
    expect(builds).toHaveLength(5);
    const probes = builds.slice(1, 4);
    expect(probes.map((c) => c.context?.["warm.tex"])).toEqual(
      ["badpkg", "siunitx", "tikz"].map((p) => warmTex([p])),
    );
    for (const p of probes) expect(tagOf(p)).toMatch(/^druckform-latex-probe:[0-9a-f]+$/);
    const final = builds[4] as Call;
    expect(tagOf(final)).toBe(image);
    expect(final.context?.["warm.tex"]).toBe(warmTex(["siunitx", "tikz"]));
    expect(final.args).toContain("org.druckform.packages=siunitx,tikz");
    const removed = calls
      .filter((c) => c.args[0] === "image" && c.args[1] === "rm")
      .flatMap((c) => c.args.slice(2));
    expect(removed).toEqual([tagOf(probes[1] as Call), tagOf(probes[2] as Call)]);
    for (const b of builds) expect(fs.existsSync(b.args.at(-1) ?? "")).toBe(false);
  });

  it("reports build-failed when the packages load alone but not together", () => {
    const { run, calls } = fakeRunner(
      dockerAnswer((c) => (tagOf(c).startsWith("druckform-latex-probe:") ? OK : FAIL)),
    );
    expect(prepareLatexImage(kits, { env: env(), run })).toEqual({
      kind: "build-failed",
      failed: [],
    });
    expect(calls.filter((c) => c.args[0] === "build")).toHaveLength(4);
  });

  it("reports build-failed with only the packages whose own probe failed", () => {
    const threeKits = [kit("@x/a-kit", ["tikz", "badpkg", "siunitx"])];
    const { run } = fakeRunner(
      dockerAnswer((c) => {
        const probe = tagOf(c).startsWith("druckform-latex-probe:");
        return probe && !(c.context?.["warm.tex"] ?? "").includes("{badpkg}") ? OK : FAIL;
      }),
    );
    expect(prepareLatexImage(threeKits, { env: env(), run })).toEqual({
      kind: "build-failed",
      failed: ["badpkg"],
    });
  });

  it("builds nothing and reports failed when no package loads", () => {
    const { run, calls } = fakeRunner(dockerAnswer(() => FAIL));
    expect(prepareLatexImage(kits, { env: env(), run })).toEqual({
      kind: "failed",
      failed: ["siunitx", "tikz"],
    });
    expect(calls.filter((c) => c.args[0] === "build")).toHaveLength(3);
  });
});

describe("findLatexImage", () => {
  const kits = [kit("@x/a-kit", ["tikz"])];

  it("returns the image when it exists", () => {
    const { run } = fakeRunner(dockerAnswer(() => OK, true));
    expect(findLatexImage(kits, { env: env(), run })).toEqual({
      packages: ["tikz"],
      image: latexImageName(BASE_ID, ["tikz"]),
    });
  });

  it("returns only the packages when it does not", () => {
    const { run } = fakeRunner(dockerAnswer(() => OK, false));
    expect(findLatexImage(kits, { env: env(), run })).toEqual({ packages: ["tikz"] });
  });

  it("makes no calls for an empty set", () => {
    const { run, calls } = fakeRunner(() => OK);
    expect(findLatexImage([], { env: env(), run })).toEqual({ packages: [] });
    expect(calls).toEqual([]);
  });
});

describe("warmLocalTectonic", () => {
  const kits = [kit("@x/a-kit", ["tikz"])];

  it("does nothing when tectonic is not installed", () => {
    const { run, calls } = fakeRunner(enoent);
    expect(warmLocalTectonic(kits, { env: env(), run })).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("compiles warm.tex in a temp folder", () => {
    const { run, calls } = fakeRunner(() => OK);
    expect(warmLocalTectonic(kits, { env: env(), run })).toEqual([]);
    expect(calls).toHaveLength(1);
    const call = calls[0] as Call;
    expect(call.cmd).toBe("tectonic");
    expect(call.args).toEqual(["--untrusted", "warm.tex"]);
    expect(call.context).toEqual({ "warm.tex": warmTex(["tikz"]) });
    expect(fs.existsSync(call.cwd ?? "")).toBe(false);
  });

  it("warns with the first stderr line when tectonic fails", () => {
    const { run } = fakeRunner(() => FAIL);
    expect(warmLocalTectonic(kits, { env: env(), run })).toEqual([
      "Could not warm the local LaTeX cache: failed",
    ]);
  });

  it("does nothing for an empty set", () => {
    const { run, calls } = fakeRunner(() => OK);
    expect(warmLocalTectonic([], { env: env(), run })).toEqual([]);
    expect(calls).toEqual([]);
  });
});
