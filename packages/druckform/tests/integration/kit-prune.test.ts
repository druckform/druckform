import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { integrityOf } from "../../src/kit/install/cache.js";
import { recordLockfile } from "../../src/kit/install/known-lockfiles.js";
import { keepTarball, tarballPath } from "../../src/kit/install/tarballs.js";
import { latexImageName, type ProcResult, type ProcRunner } from "../../src/kit/latex-image.js";
import { kitPrune, kitPruneCommand } from "../../src/kit/prune.js";
import { installedKitProject, makeWritable } from "../helpers/installed-kit.js";
import { componentYaml } from "../helpers/temp-kit.js";

const BASE = "druckform-test:base";
const BASE_ID = "sha256:base";
const FILES = { "components/box.component.yaml": componentYaml("box") };

let root: string;
let home: string;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-prune-")));
  home = path.join(root, "home");
  process.env.DRUCKFORM_HOME = home;
  process.env.DRUCK_DOCKER_IMAGE = BASE;
});

afterEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_HOME");
  Reflect.deleteProperty(process.env, "DRUCK_DOCKER_IMAGE");
  makeWritable(root);
  fs.rmSync(root, { recursive: true, force: true });
});

/** A project in `<root>/<folder>` with its own kit list and lockfile. */
function project(folder: string) {
  const proj = path.join(root, folder);
  fs.mkdirSync(proj, { recursive: true });
  return { proj, lock: path.join(proj, "druckform.lock"), ...installedKitProject(root, proj) };
}

const ok = (stdout = ""): ProcResult => ({ status: 0, stdout, stderr: "" });
const failed = (stderr = "failed"): ProcResult => ({ status: 1, stdout: "", stderr });
const noDocker: ProcRunner = () => ({
  status: null,
  stdout: "",
  stderr: "",
  error: Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" }),
});

interface FakeImage {
  name: string;
  base?: string;
  size: string;
}

/** A Docker that holds `images`; records every `docker image rm`. */
function fakeDocker(images: FakeImage[], opts: { baseId?: string } = {}) {
  const removed: string[] = [];
  const run: ProcRunner = (cmd, args) => {
    if (cmd !== "docker") return failed();
    const line = args.join(" ");
    if (line.startsWith("image ls --filter label=org.druckform.base")) {
      const listed = images.filter((i) => i.base !== undefined);
      return ok(listed.map((i) => `${i.name.replace(/:/, "\t")}\t${i.size}\n`).join(""));
    }
    if (line.startsWith("image ls --filter reference=druckform-latex-probe")) {
      const probes = images.filter((i) => i.name.startsWith("druckform-latex-probe:"));
      return ok(probes.map((i) => `${i.name.replace(/:/, "\t")}\t${i.size}\n`).join(""));
    }
    if (line === `image inspect --format {{.Id}} ${BASE}`) {
      return opts.baseId === undefined ? failed("No such image") : ok(`${opts.baseId}\n`);
    }
    if (line.startsWith("image inspect --format {{index .Config.Labels")) {
      const image = images.find((i) => i.name === args.at(-1));
      return image ? ok(`${image.base ?? ""}\n`) : failed("No such image");
    }
    if (args[0] === "image" && args[1] === "rm") {
      removed.push(...args.slice(2));
      return ok();
    }
    return failed(`unexpected: docker ${line}`);
  };
  return { run, removed };
}

describe("kitPrune: cache folders", () => {
  it("removes the cache folders no known lockfile refers to", () => {
    const a = project("a");
    const kept = a.installTgz("@acme/a-kit", FILES).dir;
    recordLockfile(a.lock);
    const b = project("b");
    const orphan = b.installTgz("@acme/b-kit", FILES).dir;
    // b's lockfile is never recorded, so nothing refers to its cache folder.

    const result = kitPrune({ dryRun: false, run: noDocker });
    expect(result.removedDirs).toEqual([orphan]);
    expect(result.removedImages).toEqual([]);
    expect(fs.existsSync(kept)).toBe(true);
    expect(fs.existsSync(orphan)).toBe(false);
    expect(fs.existsSync(path.join(home, "kits", "@acme", "b-kit"))).toBe(false);
  });

  it("keeps the folders the user-wide kits.lock refers to", () => {
    const user = installedKitProject(root, home);
    const dir = user.installTgz("@acme/user-kit", FILES).dir;
    fs.renameSync(path.join(home, "druckform.lock"), path.join(home, "kits.lock"));
    expect(kitPrune({ dryRun: false, run: noDocker }).removedDirs).toEqual([]);
    expect(fs.existsSync(dir)).toBe(true);
  });

  it("removes nothing with dryRun and lists what it would remove", () => {
    const b = project("b");
    const orphan = b.installTgz("@acme/b-kit", FILES).dir;
    const result = kitPrune({ dryRun: true, run: noDocker });
    expect(result.removedDirs).toEqual([orphan]);
    expect(fs.existsSync(orphan)).toBe(true);
  });

  it("removes nothing when a known lockfile cannot be read, and names it", () => {
    const a = project("a");
    const dirA = a.installTgz("@acme/a-kit", FILES).dir;
    recordLockfile(a.lock);
    const b = project("b");
    const dirB = b.installTgz("@acme/b-kit", FILES).dir;
    fs.writeFileSync(b.lock, "lockfileVersion: 1\nkits: [nope\n");
    recordLockfile(b.lock);
    const { run, removed } = fakeDocker([{ name: "druckform-latex:1", base: "x", size: "1GB" }]);
    expect(() => kitPrune({ dryRun: false, run })).toThrow(b.lock);
    expect(fs.existsSync(dirA)).toBe(true);
    expect(fs.existsSync(dirB)).toBe(true);
    expect(removed).toEqual([]);
  });

  it("removes nothing when the record of lockfiles cannot be read, and names it", () => {
    const a = project("a");
    const dirA = a.installTgz("@acme/a-kit", FILES).dir;
    recordLockfile(a.lock);
    const record = path.join(home, "lockfiles.yaml");
    fs.writeFileSync(record, "[nope\n");
    expect(() => kitPrune({ dryRun: false, run: noDocker })).toThrow(
      `Nothing was pruned, because ${record} could not be read.`,
    );
    expect(fs.existsSync(dirA)).toBe(true);
    expect(fs.readFileSync(record, "utf8")).toBe("[nope\n");
  });

  it.skipIf(process.getuid?.() === 0)(
    "removes nothing when a recorded lockfile cannot be reached, and names it",
    () => {
      const a = project("a");
      const dirA = a.installTgz("@acme/a-kit", FILES).dir;
      recordLockfile(a.lock);
      fs.chmodSync(a.proj, 0o000);
      expect(() => kitPrune({ dryRun: false, run: noDocker })).toThrow(
        `Nothing was pruned, because ${a.lock} could not be read.`,
      );
      fs.chmodSync(a.proj, 0o755);
      expect(fs.existsSync(dirA)).toBe(true);
    },
  );

  it("never touches folder kits or .tgz files", () => {
    const a = project("a");
    const { tgz } = a.installTgz("@acme/a-kit", FILES);
    const folder = a.installFolder("@acme/draft-kit", FILES);
    recordLockfile(a.lock);
    fs.rmSync(path.join(a.proj, "druckform.lock"));
    kitPrune({ dryRun: false, run: noDocker });
    expect(fs.existsSync(tgz)).toBe(true);
    expect(fs.existsSync(path.join(folder, "package.json"))).toBe(true);
  });
});

describe("kitPrune: kept .tgz copies", () => {
  /** A kept copy of a file no lockfile names. */
  function orphanCopy(): string {
    const other = path.join(root, "other.tgz");
    fs.writeFileSync(other, "bytes no lockfile names");
    keepTarball(other, integrityOf(other));
    return tarballPath(integrityOf(other));
  }

  it("removes a copy no known lockfile names and keeps a named one", () => {
    const a = project("a");
    const { tgz } = a.installTgz("@acme/a-kit", FILES);
    keepTarball(tgz, integrityOf(tgz));
    recordLockfile(a.lock);
    const named = tarballPath(integrityOf(tgz));
    const orphan = orphanCopy();
    const result = kitPrune({ dryRun: false, run: noDocker });
    expect(result.removedTarballs).toEqual([orphan]);
    expect(fs.existsSync(orphan)).toBe(false);
    expect(fs.existsSync(named)).toBe(true);
  });

  it("lists the copies with dryRun and removes none", () => {
    const orphan = orphanCopy();
    const result = kitPrune({ dryRun: true, run: noDocker });
    expect(result.removedTarballs).toEqual([orphan]);
    expect(fs.existsSync(orphan)).toBe(true);
  });

  it("prints the copies in the command output", () => {
    const orphan = orphanCopy();
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      lines.push(a.join(" "));
    });
    try {
      expect(kitPruneCommand({ dryRun: true, run: noDocker })).toBe(0);
      expect(lines).toEqual([`Would remove ${orphan}`]);
      expect(kitPruneCommand({ dryRun: false, run: noDocker })).toBe(0);
      expect(lines.at(-1)).toBe(`Removed ${orphan}`);
    } finally {
      log.mockRestore();
    }
  });

  it("removes no copy when a known lockfile cannot be read", () => {
    const orphan = orphanCopy();
    const b = project("b");
    fs.writeFileSync(b.lock, "lockfileVersion: 1\nkits: [nope\n");
    recordLockfile(b.lock);
    expect(() => kitPrune({ dryRun: false, run: noDocker })).toThrow(b.lock);
    expect(fs.existsSync(orphan)).toBe(true);
  });
});

describe("kitPrune: images", () => {
  function projectWithLatex() {
    const a = project("a");
    a.installTgz("@acme/a-kit", FILES, { latex: ["mhchem"] });
    a.installFolder("@acme/draft-kit", FILES, { latex: ["siunitx"] });
    recordLockfile(a.lock);
    return latexImageName(BASE_ID, ["mhchem", "siunitx"]);
  }

  it("removes images no package set needs and those built on another base", () => {
    const wanted = projectWithLatex();
    const stale = "druckform-latex:0123456789abcdef";
    const oldBase = latexImageName("sha256:old", ["mhchem", "siunitx"]);
    const { run, removed } = fakeDocker(
      [
        { name: wanted, base: BASE, size: "2.1GB" },
        { name: stale, base: BASE, size: "2GB" },
        { name: oldBase, base: "druckform-test:old", size: "2GB" },
        { name: "druckform-latex-probe:feedbeef", size: "1.9GB" },
      ],
      { baseId: BASE_ID },
    );
    const result = kitPrune({ dryRun: false, run });
    expect(result.removedImages.sort()).toEqual(
      [stale, oldBase, "druckform-latex-probe:feedbeef"].sort(),
    );
    expect(removed.sort()).toEqual(result.removedImages);
    expect(result.imageSizes[stale]).toBe("2GB");
  });

  it("without the base image, removes only images built on another base", () => {
    const wanted = projectWithLatex();
    const stale = "druckform-latex:0123456789abcdef";
    const oldBase = latexImageName("sha256:old", ["mhchem"]);
    const { run, removed } = fakeDocker([
      { name: wanted, base: BASE, size: "2GB" },
      { name: stale, base: BASE, size: "2GB" },
      { name: oldBase, base: "druckform-test:old", size: "2GB" },
    ]);
    expect(kitPrune({ dryRun: false, run }).removedImages).toEqual([oldBase]);
    expect(removed).toEqual([oldBase]);
  });

  it("lists the images with dryRun and removes none", () => {
    projectWithLatex();
    const stale = "druckform-latex:0123456789abcdef";
    const { run, removed } = fakeDocker([{ name: stale, base: BASE, size: "2GB" }], {
      baseId: BASE_ID,
    });
    expect(kitPrune({ dryRun: true, run }).removedImages).toEqual([stale]);
    expect(removed).toEqual([]);
  });
});
