import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadTypeScriptComponent } from "../../src/component/typescript.js";
import { buildGlossaryView } from "../../src/latex/glossary-view.js";
import { bundleRestricted } from "../../src/sandbox/bundle.js";
import { NO_PERMISSIONS, type Permissions } from "../../src/sandbox/permissions.js";
import { type OwnerInfo, RestrictedProcess, SandboxError } from "../../src/sandbox/process.js";
import type { RenderCtx } from "../../src/sdk/types.js";
import { testCtx } from "../helpers/render-component.js";

const nodeMajor = Number(process.versions.node.split(".")[0]);

let root: string;
let project: string;
const procs: RestrictedProcess[] = [];

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sandbox-proc-")));
  project = path.join(root, "project");
  fs.mkdirSync(path.join(project, "components"), { recursive: true });
});
afterEach(() => {
  for (const p of procs.splice(0)) p.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const write = (rel: string, body: string) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
  return p;
};

function owner(perms: Partial<Permissions> = {}, over: Partial<OwnerInfo> = {}): OwnerInfo {
  return {
    kind: "project",
    label: `the project ${project}`,
    declaredIn: path.join(project, "druckform.yaml"),
    permissions: { ...NO_PERMISSIONS, env: [], ...perms },
    readDirs: [path.join(project, "components")],
    projectDir: project,
    ...over,
  };
}

function start(o: OwnerInfo, opts: ConstructorParameters<typeof RestrictedProcess>[1] = {}) {
  const proc = new RestrictedProcess(o, opts);
  procs.push(proc);
  return proc;
}

/** Writes `body` as a project component, bundles it and loads it into a new process. */
async function load(
  body: string,
  perms: Partial<Permissions> = {},
  opts: ConstructorParameters<typeof RestrictedProcess>[1] = {},
) {
  const src = write("project/components/c.ts", body);
  const bundle = await bundleRestricted(src, project);
  const proc = start(owner(perms), opts);
  return { src, proc, def: proc.load(src, bundle) };
}

/** A component whose render returns the result of `expr` (with `fs`, `cp` and `p` in scope). */
const returning = (expr: string) => `import { z } from "zod";
import fs from "node:fs";
import cp from "node:child_process";
export const schema = z.object({ c: z.string().optional() });
export const meta = { name: "c", description: "probe", acceptsChildren: false };
export function render(p, _children, ctx) { return ${expr}; }
`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Whether process `pid` is gone within `ms`. */
async function goneWithin(pid: number, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await sleep(50);
  }
  return false;
}

function errorOf(fn: () => unknown): Error {
  try {
    fn();
  } catch (e) {
    return e as Error;
  }
  throw new Error("expected a throw");
}

const PARITY = `import { z } from "zod";
import { tokenRef } from "@druckform/core";
export const schema = z.object({
  title: z.string(),
  accent: tokenRef("accent"),
  size: z.enum(["s", "m"]).default("m"),
});
export const meta = { name: "box", description: "A box", acceptsChildren: true, requiredTokens: ["muted"] };
export const preamble = "\\\\usepackage{box}";
export function render(p, children, ctx) {
  if (p.title === "bad") throw new Error("bad title");
  const first = ctx.glossary.use("API", false);
  const again = ctx.glossary.use("API", false);
  return [
    ctx.token(p.accent), ctx.color("accent"), ctx.asset("logo.pdf"), p.title, p.size, children,
    JSON.stringify(first), JSON.stringify(again), JSON.stringify(ctx.glossary.lookup("API")),
    String(ctx.glossary.lookup("nope")), ctx.glossary.keyOf(" a   b "), ctx.glossary.hasGlossary,
    JSON.stringify(ctx.glossary.entries), ctx.glossary.claimTargets(), ctx.glossary.claimTargets(),
    ctx.refTypes.join(","), ctx.frontmatter.title, ctx.label("x y"), String(ctx.resolveSection("s")),
    ctx.profile, ctx.templateDir,
  ].join("|");
}
`;

function glossaryCtx(): RenderCtx {
  return testCtx({
    frontmatter: { title: "Doc" },
    glossary: buildGlossaryView({
      definitions: new Map([["API", { definition: "Interface", file: "g.yaml" }]]),
      uses: [{ key: "API", plain: false, line: 1 }],
      hasGlossary: true,
      keyOf: (content, key) => (key ?? content).replace(/\s+/g, " ").trim(),
    }),
  });
}

describe("RestrictedProcess", () => {
  it("loads and renders like the in-process loader", async () => {
    const { src, def } = await load(PARITY);
    const local = await loadTypeScriptComponent(src);
    expect(def.schema).toBeUndefined();
    expect(def.meta).toEqual(local.meta);
    expect(def.jsonSchema).toEqual(local.jsonSchema);
    expect([...def.requiredTokens].sort()).toEqual([...local.requiredTokens].sort());
    expect(def.preamble).toBe(local.preamble);

    const params = { title: "Hi", accent: "accent" };
    const out = def.render(params, "kids", glossaryCtx());
    expect(out).toBe(local.render(params, "kids", glossaryCtx()));
    expect(out).toContain("druckgls");

    expect(def.checks.paramNames()).toEqual(local.checks.paramNames());
    expect(def.checks.issues("size", "x")).toEqual(local.checks.issues("size", "x"));
    expect(def.checks.issues("size", "s")).toEqual([]);
    expect(def.checks.required("title")).toBe(true);
    expect(def.checks.required("size")).toBe(false);
    expect(def.checks.parse(params)).toEqual(local.checks.parse(params));
  });

  it("component errors keep their message", async () => {
    const { src, def } = await load(PARITY);
    const local = await loadTypeScriptComponent(src);
    const bad = errorOf(() => def.render({ title: "bad", accent: "a" }, "", testCtx()));
    expect(bad).toBeInstanceOf(Error);
    expect(bad).not.toBeInstanceOf(SandboxError);
    expect(bad.message).toBe("bad title");

    const zodErr = errorOf(() => def.render({}, "", testCtx()));
    const localErr = errorOf(() => local.render({}, "", testCtx()));
    expect(zodErr.message).toBe(localErr.message);
    expect(errorOf(() => def.checks.parse({})).message).toBe(localErr.message);
  });

  it("a throwing callback becomes the component's error", async () => {
    const { def } = await load(returning("ctx.color(p.c)"));
    const ctx = testCtx({
      color: (n) => {
        if (n === "nope") throw new Error("Unknown colour token 'nope'");
        return "druckAccent";
      },
    });
    expect(errorOf(() => def.render({ c: "nope" }, "", ctx)).message).toContain(
      "Unknown colour token 'nope'",
    );
    expect(def.render({ c: "accent" }, "", ctx)).toBe("druckAccent");
  });

  it("ctx.permissions inside the child equals the owner's permissions", async () => {
    const perms = { readProject: true, env: ["DF_SOME_VAR"] };
    const { def } = await load(returning("JSON.stringify(ctx.permissions)"), perms);
    expect(JSON.parse(def.render({}, "", testCtx()))).toEqual({ ...NO_PERMISSIONS, ...perms });
  });

  it("keeps undefined distinct from null", async () => {
    const { def } = await load(returning("String(ctx.directiveContent)"));
    expect(def.render({}, "", testCtx({ directiveContent: undefined }))).toBe("undefined");
  });

  it("stops an endless loop after the call budget", { timeout: 40_000 }, async () => {
    const { src, def } = await load(
      returning("(() => { while (true) {} })()"),
      {},
      {
        callTimeoutMs: 2_000,
      },
    );
    const t0 = Date.now();
    const err = errorOf(() => def.render({}, "", testCtx()));
    expect(Date.now() - t0).toBeLessThan(3_500);
    expect(err).toBeInstanceOf(SandboxError);
    expect(err.message).toContain(src);
    expect(err.message).toContain("did not finish within 2 s");
    // A killed process is not restarted.
    expect(errorOf(() => def.render({}, "", testCtx()))).toBeInstanceOf(SandboxError);
  });

  it("says 30 s with the default budget", async () => {
    const { proc } = await load(returning("''"));
    expect(proc.callTimeoutMs).toBe(30_000);
  });

  it("ends a process that runs out of memory", { timeout: 40_000 }, async () => {
    const { src, def } = await load(
      returning("(() => { const a = []; while (true) a.push(new Array(1e6).fill(1.5)); })()"),
    );
    const err = errorOf(() => def.render({}, "", testCtx()));
    expect(err).toBeInstanceOf(SandboxError);
    expect(err.message).toContain(`the project ${project}`);
    expect(err.message).toContain(src);
    expect(err.message).toMatch(/out of memory/);
  });

  it("reports a process that exits", async () => {
    const { def } = await load(returning("process.exit(3)"));
    const err = errorOf(() => def.render({}, "", testCtx()));
    expect(err).toBeInstanceOf(SandboxError);
    expect(err.message).toContain(`the project ${project}`);
    expect(err.message).toContain("exited with code 3");
  });

  describe("access without a permission", () => {
    const declaredIn = () =>
      `Declare it under permissions in ${path.join(project, "druckform.yaml")}`;

    it("reading a file", async () => {
      write("project/data.txt", "secret");
      const { def } = await load(returning("fs.readFileSync(p.c, 'utf8')"));
      for (const file of ["/etc/hosts", path.join(project, "data.txt")]) {
        const err = errorOf(() => def.render({ c: file }, "", testCtx()));
        expect(err.message).toContain("permission 'readProject'");
        expect(err.message).toContain(declaredIn());
      }
      const granted = await load(returning("fs.readFileSync(p.c, 'utf8')"), { readProject: true });
      expect(granted.def.render({ c: path.join(project, "data.txt") }, "", testCtx())).toBe(
        "secret",
      );
    });

    it("writing a file", async () => {
      const out = path.join(project, "out.txt");
      const { def } = await load(returning("(fs.writeFileSync(p.c, 'x'), 'done')"));
      const err = errorOf(() => def.render({ c: out }, "", testCtx()));
      expect(err.message).toContain("permission 'writeProject'");
      expect(err.message).toContain(declaredIn());
      const granted = await load(returning("(fs.writeFileSync(p.c, 'x'), 'done')"), {
        writeProject: true,
      });
      expect(granted.def.render({ c: out }, "", testCtx())).toBe("done");
      expect(fs.readFileSync(out, "utf8")).toBe("x");
    });

    it("starting a program", async () => {
      const body = returning("(cp.execSync('true'), 'ran')");
      const { def } = await load(body);
      const err = errorOf(() => def.render({}, "", testCtx()));
      expect(err.message).toContain("permission 'programs'");
      expect(err.message).toContain(declaredIn());
      const granted = await load(body, { programs: true });
      expect(granted.def.render({}, "", testCtx())).toBe("ran");
    });

    it.runIf(nodeMajor >= 26)("opening a socket (Node 26)", async () => {
      const server = net.createServer((s) => s.destroy());
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const port = (server.address() as net.AddressInfo).port;
      const body = `import net from "node:net";
import { z } from "zod";
const result = await new Promise((resolve, reject) => {
  const s = net.connect(${port}, "127.0.0.1");
  s.on("connect", () => { s.destroy(); resolve("connected"); });
  s.on("error", reject);
});
export const schema = z.object({});
export const meta = { name: "n", description: "net", acceptsChildren: false };
export function render() { return result; }
`;
      try {
        const err = await load(body).catch((e) => e);
        expect(err).toBeInstanceOf(Error);
        expect(err.message).toContain("permission 'network'");
        expect(err.message).toContain(declaredIn());
        const granted = await load(body, { network: true });
        expect(granted.def.render({}, "", testCtx())).toBe("connected");
      } finally {
        server.close();
      }
    });
  });

  describe.runIf(nodeMajor >= 26)("network denials (Node 26)", () => {
    let server: net.Server;
    let port: number;
    const declaredIn = () =>
      `Declare it under permissions in ${path.join(project, "druckform.yaml")}`;
    beforeEach(async () => {
      server = net.createServer((s) => s.destroy());
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      port = (server.address() as net.AddressInfo).port;
    });
    afterEach(() => {
      server.close();
    });

    it("fetch at the top level gets the network hint", async () => {
      const body = `import { z } from "zod";
const rates = await fetch("http://127.0.0.1:${port}/").then((r) => r.text());
export const schema = z.object({});
export const meta = { name: "n", description: "net", acceptsChildren: false };
export function render() { return rates; }
`;
      const err = await load(body).catch((e) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err.message).toContain("fetch failed");
      expect(err.message).toContain("permission 'network'");
      expect(err.message).toContain(declaredIn());
    });

    it("a socket without an error listener fails the call, and the process lives on", async () => {
      const src = write(
        "project/components/sock.ts",
        `import net from "node:net";
import { z } from "zod";
net.connect(${port}, "127.0.0.1");
await new Promise((r) => setTimeout(r, 2000));
export const schema = z.object({});
export const meta = { name: "s", description: "sock", acceptsChildren: false };
export function render() { return "never"; }
`,
      );
      const ok = write("project/components/ok.ts", returning("'still here'"));
      const proc = start(owner());
      let err: Error | undefined;
      try {
        proc.load(src, await bundleRestricted(src, project));
      } catch (e) {
        err = e as Error;
      }
      expect(err?.message).toContain("permission 'network'");
      expect(err?.message).toContain(declaredIn());
      const def = proc.load(ok, await bundleRestricted(ok, project));
      expect(def.render({}, "", testCtx())).toBe("still here");
    });
  });

  it("passes only declared environment variables", async () => {
    process.env.DF_SANDBOX_SECRET = "s3cret";
    try {
      const expr =
        "[process.env.DF_SANDBOX_SECRET, process.env.HOME, process.env.PATH].map(String).join('|')";
      const none = await load(returning(expr));
      expect(none.def.render({}, "", testCtx())).toBe("undefined|undefined|undefined");
      const some = await load(returning(expr), { env: ["DF_SANDBOX_SECRET"] });
      expect(some.def.render({}, "", testCtx())).toBe("s3cret|undefined|undefined");
    } finally {
      Reflect.deleteProperty(process.env, "DF_SANDBOX_SECRET");
    }
  });

  describe("the channel", () => {
    const META = `{ meta: { name: "f", description: "fake", acceptsChildren: false, form: "leaf" }, jsonSchema: {}, requiredTokens: [] }`;
    /** A stand-in child that answers through `onMessage(m)`. */
    function fakeChild(onMessage: string): string {
      return write(
        "fake/child.mjs",
        `import fs from "node:fs";
import v8 from "node:v8";
process.on("disconnect", () => process.exit(0));
const ok = ${META};
function frame(msg) {
  const body = v8.serialize(msg);
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
}
process.on("message", (m) => { ${onMessage} });
`,
      );
    }
    const fakeLoad = (childScript: string) => {
      const proc = start(owner(), { childScript, callTimeoutMs: 5_000 });
      return { proc, def: () => proc.load(path.join(project, "components/c.ts"), "") };
    };

    it("rejects a reply to a request that was never sent", () => {
      const { def } = fakeLoad(fakeChild("process.send({ id: m.id + 100, ok: true, value: ok });"));
      const err = errorOf(def);
      expect(err).toBeInstanceOf(SandboxError);
      expect(err.message).toMatch(/never sent/);
    });

    it("rejects a second reply to the same request", () => {
      const { def } = fakeLoad(
        fakeChild(`if (m.type === "load") { process.send({ id: m.id, ok: true, value: ok }); return; }
process.send({ id: m.id - 1, ok: true, value: "forged" });
process.send({ id: m.id, ok: true, value: "real" });`),
      );
      const loaded = def();
      const err = errorOf(() => loaded.render({}, "", testCtx()));
      expect(err).toBeInstanceOf(SandboxError);
      expect(err.message).toMatch(/answered request \d+ twice/);
    });

    it("stops a child that answers while no call is running", async () => {
      const { proc, def } = fakeLoad(
        fakeChild(`process.send({ id: m.id, ok: true, value: ok });
process.send({ id: m.id, ok: true, value: ok });`),
      );
      const loaded = def();
      expect(await goneWithin(proc.pid as number, 3_000)).toBe(true);
      const err = errorOf(() => loaded.render({}, "", testCtx()));
      expect(err).toBeInstanceOf(SandboxError);
      expect(err.message).toContain(`the project ${project}`);
      expect(err.message).toMatch(/while no call was running/);
    });

    it("stops a callback frame whose length is over the cap", async () => {
      const { proc, def } = fakeLoad(
        fakeChild(`if (m.type === "load") { process.send({ id: m.id, ok: true, value: ok }); return; }
const head = Buffer.alloc(4);
head.writeUInt32LE(0xffffffff);
fs.writeSync(5, head);`),
      );
      const loaded = def();
      const err = errorOf(() => loaded.render({}, "", testCtx()));
      expect(err).toBeInstanceOf(SandboxError);
      expect(err.message).toMatch(/longer than/);
      expect(await goneWithin(proc.pid as number, 3_000)).toBe(true);
    });

    it("rejects a callback that is not on the list", () => {
      const { def } = fakeLoad(
        fakeChild(`if (m.type === "load") { process.send({ id: m.id, ok: true, value: ok }); return; }
fs.writeSync(5, frame({ id: 1, call: m.id, name: "process.exit", args: [] }));`),
      );
      const loaded = def();
      const err = errorOf(() => loaded.render({}, "", testCtx()));
      expect(err).toBeInstanceOf(SandboxError);
      expect(err.message).toContain("process.exit");
    });
  });

  it("a component flooding the channel after render returns is stopped", async () => {
    const { proc, def } = await load(
      returning(`(setTimeout(() => {
        for (let i = 0; i < 2000; i++) process.send({ id: 1, ok: true, value: "x".repeat(100000) });
      }, 20), "ok")`),
    );
    expect(def.render({}, "", testCtx())).toBe("ok");
    expect(await goneWithin(proc.pid as number, 5_000)).toBe(true);
    const err = errorOf(() => def.render({}, "", testCtx()));
    expect(err).toBeInstanceOf(SandboxError);
    expect(err.message).toContain(`the project ${project}`);
    expect(err.message).toMatch(/while no call was running/);
  });

  it("close() does not signal the pid of a child that already died", async () => {
    const { proc, def } = await load(returning("(setTimeout(() => process.exit(0), 20), 'ok')"));
    expect(def.render({}, "", testCtx())).toBe("ok");
    const pid = proc.pid as number;
    expect(await goneWithin(pid, 3_000)).toBe(true);
    const kill = vi.spyOn(process, "kill");
    try {
      proc.close();
      expect(kill.mock.calls.filter(([p]) => p === pid)).toEqual([]);
    } finally {
      kill.mockRestore();
    }
  });

  it("close() leaves no child process and can be called twice", async () => {
    const { proc } = await load(returning("''"));
    const pid = proc.pid;
    expect(pid).toBeTypeOf("number");
    expect(() => process.kill(pid as number, 0)).not.toThrow();
    proc.close();
    expect(() => process.kill(pid as number, 0)).toThrow();
    proc.close();
    expect(errorOf(() => proc.load("x.ts", ""))).toBeInstanceOf(SandboxError);
  });

  describe("kits", () => {
    const SUFFIX = " Upgrade to Node 26, or render with --engine docker.";
    const kitOwner = () =>
      owner({}, { kind: "kit", label: "kit '@acme/x'", declaredIn: "/k/package.json" });

    it.runIf(nodeMajor < 26)("are refused before Node 26", async () => {
      const src = write("project/components/c.ts", returning("'k'"));
      const bundle = await bundleRestricted(src, project);
      const proc = start(kitOwner());
      const err = errorOf(() => proc.load(src, bundle));
      expect(err).toBeInstanceOf(SandboxError);
      expect(err.message).toBe(
        `Kit '@acme/x' contains code and needs Node 26 or later; this is Node ${process.versions.node}.${SUFFIX}`,
      );
      expect(proc.pid).toBeUndefined();
    });

    it.runIf(nodeMajor >= 26)("an installed kit's denial points at its author", async () => {
      const src = write("project/components/c.ts", returning("fs.readFileSync('/etc/hosts')"));
      const bundle = await bundleRestricted(src, project);
      const proc = start(
        owner(
          {},
          {
            kind: "kit",
            label: "kit '@acme/x'",
            declaredIn: "/cache/x/package.json",
            installedKit: "@acme/x",
          },
        ),
      );
      const err = errorOf(() => proc.load(src, bundle).render({}, "", testCtx()));
      expect(err.message).toContain(
        `Kit '@acme/x' does not declare readProject. Ask its author to add it to "druckform.permissions" in the kit's package.json, or use another kit.`,
      );
      expect(err.message).not.toContain("/cache/x/package.json");
    });

    it.runIf(nodeMajor >= 26)("run on Node 26", async () => {
      const src = write("project/components/c.ts", returning("'k'"));
      const bundle = await bundleRestricted(src, project);
      const proc = start(kitOwner());
      expect(proc.load(src, bundle).render({}, "", testCtx())).toBe("k");
    });
  });
});
