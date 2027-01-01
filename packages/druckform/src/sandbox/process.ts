/**
 * Runs code components in a restricted Node process, one per owner, behind a synchronous
 * `ComponentDef`. A worker thread owns the child process (`bridge-worker.ts`); for every call
 * the main thread posts the request and blocks in `Atomics.wait` until the worker relays the
 * reply, running `ctx` callbacks the child asks for in between. Every wait has a deadline.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MessageChannel,
  type MessagePort,
  receiveMessageOnPort,
  Worker,
} from "node:worker_threads";
import esbuild from "esbuild";
import { assertValidPart } from "../component/part.js";
import type { ComponentDef, RenderCtx, SchemaChecks } from "../sdk/types.js";
import {
  type BridgeData,
  CALLBACK_NAMES,
  type CallbackAnswer,
  type CallbackRequest,
  type CheckOp,
  type CtxData,
  type ErrorInfo,
  EXITED,
  type FromWorker,
  type LoadResult,
  type Request,
  SEQ,
  type ToWorker,
} from "./messages.js";
import { childEnv, childNodeArgs, type Permissions } from "./permissions.js";

/** Who a restricted process runs code for. */
export interface OwnerInfo {
  kind: "kit" | "project" | "user";
  /** Names the owner in errors, e.g. `kit '@acme/x'` or `the project /p`. */
  label: string;
  /** Where the permissions are declared, e.g. `/p/druckform.yaml` or `<kit>/package.json`. */
  declaredIn: string;
  /**
   * An installed kit's name. Its package.json sits read-only in the cache, so a denial points
   * at the kit's author instead.
   */
  installedKit?: string;
  permissions: Permissions;
  /** Folders the code may always read (real paths). */
  readDirs: string[];
  /** The project folder `readProject` and `writeProject` refer to (real path). */
  projectDir: string;
}

/** What to do about a permission `owner` lacks. */
export function deniedHint(owner: OwnerInfo, permission: string): string {
  if (owner.installedKit !== undefined) {
    return `Kit '${owner.installedKit}' does not declare ${permission}. Ask its author to add it to "druckform.permissions" in the kit's package.json, or use another kit.`;
  }
  return `The component needs the permission '${permission}'. Declare it under permissions in ${owner.declaredIn}.`;
}

/** A restricted process failed, or broke the protocol. Component errors are plain `Error`s. */
export class SandboxError extends Error {
  override name = "SandboxError";
}

export interface RestrictedProcessOptions {
  /** Budget of one call, callbacks included. Default 30 000. */
  callTimeoutMs?: number;
  /** For tests: another child script. */
  childScript?: string;
}

const NODE_MAJOR = Number(process.versions.node.split(".")[0]);
/** How long to wait for the child to be gone after killing it. */
const REAP_MS = 2_000;

/** Node's `err.permission` → the permission that grants it. */
const PERMISSION_OF: Record<string, "readProject" | "writeProject" | "programs"> = {
  FileSystemRead: "readProject",
  FileSystemWrite: "writeProject",
  ChildProcess: "programs",
};

let scripts: { child: string; bridge: string } | undefined;

/**
 * The child and worker scripts. From `dist/` the tsup outputs; from `src/` (tests) they are
 * built once per process into the temp folder, named by a hash of their content.
 */
function sandboxScripts(): { child: string; bridge: string } {
  if (scripts) return scripts;
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const distChild = path.join(dir, "sandbox-child.js");
  if (fs.existsSync(distChild)) {
    scripts = {
      child: fs.realpathSync(distChild),
      bridge: fs.realpathSync(path.join(dir, "sandbox-bridge.js")),
    };
    return scripts;
  }
  const build = (entry: string) => {
    const r = esbuild.buildSync({
      entryPoints: [path.join(dir, entry)],
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node22",
      write: false,
      logLevel: "silent",
    });
    const text = r.outputFiles[0]?.text;
    if (!text) throw new Error(`esbuild produced no output for ${entry}`);
    return text;
  };
  const child = build("child.ts");
  const bridge = build("bridge-worker.ts");
  const hash = createHash("sha256").update(child).update("\0").update(bridge).digest("hex");
  const out = path.join(fs.realpathSync(os.tmpdir()), `druckform-sandbox-${hash.slice(0, 16)}`);
  fs.mkdirSync(out, { recursive: true });
  const put = (name: string, text: string) => {
    const file = path.join(out, name);
    if (!fs.existsSync(file)) {
      // Another test process may write the same file at the same time.
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, file);
    }
    return file;
  };
  scripts = { child: put("child.mjs", child), bridge: put("bridge.mjs", bridge) };
  return scripts;
}

// Children are killed when druckform exits, also without close() and on a signal: a child busy
// in a loop would not notice that druckform is gone.
const live = new Set<RestrictedProcess>();
const SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;
let exitHook = false;
function killLive(): void {
  for (const p of live) p.kill();
}
function onSignal(signal: NodeJS.Signals): void {
  killLive();
  for (const s of SIGNALS) process.removeListener(s, onSignal);
  // When nobody else handles the signal, end as it would have without this handler.
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
}
function killAllOnExit(): void {
  if (exitHook) return;
  exitHook = true;
  process.on("exit", killLive);
  for (const s of SIGNALS) process.on(s, onSignal);
}

function runCallback(ctx: RenderCtx, name: string, args: unknown[]): unknown {
  const one = args as [string];
  switch (name) {
    case "token":
      return ctx.token(...one);
    case "color":
      return ctx.color(...one);
    case "asset":
      return ctx.asset(...one);
    case "resolveSection":
      return ctx.resolveSection(...one);
    case "label":
      return ctx.label(...one);
    case "glossary.keyOf":
      return ctx.glossary.keyOf(...(args as [string, string?]));
    case "glossary.lookup":
      return ctx.glossary.lookup(...one);
    case "glossary.use":
      return ctx.glossary.use(...(args as [string, boolean]));
    default:
      return ctx.glossary.claimTargets();
  }
}

function ctxData(ctx: RenderCtx, permissions: Permissions): CtxData {
  const data: CtxData = {
    style: ctx.style,
    frontmatter: ctx.frontmatter,
    frontmatterData: ctx.frontmatterData,
    profile: ctx.profile,
    includeDrafts: ctx.includeDrafts,
    templateDir: ctx.templateDir,
    refTypes: [...ctx.refTypes],
    permissions: { ...permissions, env: [...permissions.env] },
    glossary: { hasGlossary: ctx.glossary.hasGlossary, entries: ctx.glossary.entries },
  };
  if ("directiveContent" in ctx) data.directiveContent = ctx.directiveContent;
  if ("plainContext" in ctx) data.plainContext = ctx.plainContext;
  return data;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

export class RestrictedProcess {
  readonly callTimeoutMs: number;
  readonly #owner: OwnerInfo;
  readonly #childScript: string | undefined;
  #worker: Worker | undefined;
  #port: MessagePort | undefined;
  #seq: Int32Array | undefined;
  #pid: number | undefined;
  /** Set once the process cannot be used any more: why. */
  #dead: string | undefined;
  #exited = false;
  #nextId = 1;
  #lastCallback = 0;

  /** Starts nothing yet: the process starts with the first `load`. */
  constructor(owner: OwnerInfo, opts: RestrictedProcessOptions = {}) {
    this.#owner = owner;
    this.callTimeoutMs = opts.callTimeoutMs ?? 30_000;
    this.#childScript = opts.childScript;
  }

  /** Process id of the child, once started. */
  get pid(): number | undefined {
    return this.#pid;
  }

  /** Evaluates a bundle (from `bundleRestricted`) in the process. The schema stays there. */
  load(sourcePath: string, bundle: string): ComponentDef {
    if (this.#owner.kind === "kit" && NODE_MAJOR < 26) {
      const label = this.#owner.label;
      throw new SandboxError(
        `${label.charAt(0).toUpperCase()}${label.slice(1)} contains code and needs Node 26 or later; this is Node ${process.versions.node}. Upgrade to Node 26, or render with --engine docker.`,
      );
    }
    this.#start();
    let key = 0;
    const value = this.#call((id) => {
      key = id;
      return { id, type: "load", source: sourcePath, code: bundle };
    }, sourcePath);
    const r = value as LoadResult;
    if (!isObject(r) || !isObject(r.meta) || !Array.isArray(r.requiredTokens)) {
      this.#violation(`answered the load of ${sourcePath} with something that is not a component`);
    }
    const check =
      (op: CheckOp) =>
      (...args: unknown[]) =>
        this.#call((id) => ({ id, type: "check", key, op, args }), sourcePath);
    const checks: SchemaChecks = {
      paramNames: check("paramNames") as SchemaChecks["paramNames"],
      issues: check("issues") as SchemaChecks["issues"],
      required: check("required") as SchemaChecks["required"],
      parse: check("parse"),
    };
    const permissions = this.#owner.permissions;
    const def: ComponentDef = {
      meta: r.meta,
      checks,
      jsonSchema: r.jsonSchema,
      render: (params, children, ctx, element) =>
        this.#call(
          (id) => ({
            id,
            type: "render",
            key,
            params,
            children,
            ctx: ctxData(ctx, permissions),
            element,
          }),
          sourcePath,
          ctx,
        ) as string,
      requiredTokens: new Set(r.requiredTokens),
      ...(r.preamble !== undefined ? { preamble: r.preamble } : {}),
    };
    assertValidPart(def, sourcePath);
    return def;
  }

  /** Stops the child and the worker. Idempotent. */
  close(): void {
    this.#dead ??= `The process for ${this.#owner.label} was closed.`;
    this.#shutdown();
  }

  /**
   * @internal Kills the child by pid, without waiting: on druckform's exit, and when the
   * worker does not answer. Never once the worker saw the exit, as the pid may be reused.
   */
  kill(): void {
    const reaped = this.#seq !== undefined && Atomics.load(this.#seq, EXITED) === 1;
    if (this.#pid !== undefined && !this.#exited && !reaped) {
      try {
        process.kill(this.#pid, "SIGKILL");
      } catch {
        // already gone
      }
    }
  }

  #start(): void {
    if (this.#dead) throw new SandboxError(this.#dead);
    if (this.#worker) return;
    const o = this.#owner;
    const s = sandboxScripts();
    const childScript = this.#childScript ?? s.child;
    const args = [
      ...childNodeArgs(o.permissions, {
        readDirs: o.readDirs,
        projectDir: o.projectDir,
        nodeMajor: NODE_MAJOR,
      }),
      `--allow-fs-read=${childScript}`,
      childScript,
    ];
    const signal = new SharedArrayBuffer(8);
    const { port1, port2 } = new MessageChannel();
    const data: BridgeData = {
      signal,
      port: port2,
      command: process.execPath,
      args,
      env: childEnv(o.permissions, process.env),
      cwd: o.projectDir,
    };
    this.#seq = new Int32Array(signal);
    this.#port = port1;
    this.#worker = new Worker(s.bridge, { workerData: data, transferList: [port2] });
    this.#worker.unref();
    // The worker reports its own failures through the exit or a timeout.
    this.#worker.on("error", () => {});
    live.add(this);
    killAllOnExit();
  }

  /** The next message from the worker, or undefined at the deadline. */
  #next(deadline: number): FromWorker | undefined {
    const port = this.#port as MessagePort;
    const seq = this.#seq as Int32Array;
    for (;;) {
      const seen = Atomics.load(seq, SEQ);
      const r = receiveMessageOnPort(port);
      if (r) return r.message as FromWorker;
      const left = deadline - Date.now();
      if (left <= 0) return undefined;
      Atomics.wait(seq, SEQ, seen, left);
    }
  }

  #exitReason(m: Extract<FromWorker, { kind: "exit" | "failed" }>): string {
    if (m.kind === "failed") return `it could not run: ${m.message}`;
    if (m.outOfMemory) return "it ran out of memory (the limit is 512 MB)";
    if (m.signal) return `it was ended by signal ${m.signal}`;
    return `it exited with code ${m.code}`;
  }

  /** Handles a worker message outside a call's reply; true when the child is gone. */
  #housekeeping(m: FromWorker, while_: string): boolean {
    if (m.kind === "spawned") {
      this.#pid = m.pid;
      return false;
    }
    if (m.kind === "exit" || m.kind === "failed") {
      this.#exited = true;
      this.#dead ??= `The process for ${this.#owner.label} ended ${while_}: ${this.#exitReason(m)}.`;
      return true;
    }
    if (m.kind === "violation") {
      this.#dead ??= `The process for ${this.#owner.label} ${m.message}; it was stopped.`;
      return true;
    }
    return false;
  }

  /** Messages that arrived between calls: anything but housekeeping breaks the protocol. */
  #drain(): void {
    if (!this.#port || this.#dead) return;
    for (;;) {
      const r = receiveMessageOnPort(this.#port);
      if (!r) return;
      const m = r.message as FromWorker;
      if (this.#housekeeping(m, "between calls")) {
        this.#shutdown();
        return;
      }
      if (m.kind === "reply") this.#badReply(m.msg);
      if (m.kind === "callback") this.#violation("asked for a callback while no call was running");
    }
  }

  #badReply(msg: unknown): never {
    const id = isObject(msg) ? msg.id : undefined;
    if (typeof id === "number" && Number.isInteger(id) && id > 0 && id < this.#nextId) {
      this.#violation(`answered request ${id} twice`);
    }
    this.#violation(`sent a reply to request ${String(id)}, which was never sent`);
  }

  /** The child broke the protocol: it is stopped, and the call fails. */
  #violation(what: string): never {
    const text = `The process for ${this.#owner.label} ${what}; it was stopped.`;
    this.#dead ??= text;
    this.#shutdown();
    throw new SandboxError(text);
  }

  #post(m: ToWorker): void {
    (this.#port as MessagePort).postMessage(m);
  }

  #call(make: (id: number) => Request, sourcePath: string, ctx?: RenderCtx): unknown {
    this.#drain();
    if (this.#dead) throw new SandboxError(this.#dead);
    const id = this.#nextId++;
    const deadline = Date.now() + this.callTimeoutMs;
    try {
      this.#post({ kind: "send", msg: make(id) });
    } catch (e) {
      throw new SandboxError(
        `Cannot send the call of ${sourcePath} to its process: ${(e as Error).message}`,
      );
    }
    for (;;) {
      const m = this.#next(deadline);
      if (!m) {
        const secs = Math.round(this.callTimeoutMs / 100) / 10;
        const text = `${sourcePath} did not finish within ${secs} s; the process for ${this.#owner.label} was stopped.`;
        this.#dead ??= text;
        this.#shutdown();
        throw new SandboxError(text);
      }
      if (this.#housekeeping(m, `while running ${sourcePath}`)) {
        this.#shutdown();
        throw new SandboxError(this.#dead as string);
      }
      if (m.kind === "reply") {
        const msg = m.msg;
        if (!isObject(msg) || msg.id !== id) this.#badReply(msg);
        if (msg.ok === true) return msg.value;
        throw this.#componentError(
          isObject(msg.error) ? (msg.error as unknown as ErrorInfo) : undefined,
        );
      }
      if (m.kind === "callback") this.#answer(m.msg, id, ctx);
    }
  }

  #answer(msg: unknown, call: number, ctx: RenderCtx | undefined): void {
    const req = msg as CallbackRequest;
    if (
      !isObject(msg) ||
      typeof req.id !== "number" ||
      req.id <= this.#lastCallback ||
      req.call !== call ||
      !Array.isArray(req.args)
    ) {
      this.#violation("sent a malformed callback");
    }
    this.#lastCallback = req.id;
    if (!ctx || !CALLBACK_NAMES.has(req.name)) {
      this.#violation(
        `asked for '${String(req.name)}', which is not a callback components may use`,
      );
    }
    let answer: CallbackAnswer;
    try {
      answer = { id: req.id, ok: true, value: runCallback(ctx, req.name, req.args) };
    } catch (e) {
      answer = { id: req.id, ok: false, message: e instanceof Error ? e.message : String(e) };
    }
    try {
      this.#post({ kind: "answer", msg: answer });
    } catch (e) {
      this.#post({
        kind: "answer",
        msg: {
          id: req.id,
          ok: false,
          message: `'${req.name}' gave an answer that cannot be sent: ${(e as Error).message}`,
        },
      });
    }
  }

  /** The component's error with its message; access denials get a hint. */
  #componentError(info: ErrorInfo | undefined): Error {
    const message = String(info?.message ?? "The component failed without a message");
    if (info?.code !== "ERR_ACCESS_DENIED") return new Error(message);
    const p = this.#owner.permissions;
    const name =
      (info.permission && Object.hasOwn(PERMISSION_OF, info.permission)
        ? PERMISSION_OF[info.permission]
        : undefined) || (/--allow-net/.test(message) ? "network" : undefined);
    if (!name || p[name]) return new Error(message);
    return new Error(`${message.replace(/\.$/, "")}. ${deniedHint(this.#owner, name)}`);
  }

  /** Kills the child, waits (bounded) until it is gone, and ends the worker. */
  #shutdown(): void {
    const worker = this.#worker;
    if (!worker) return;
    this.#worker = undefined;
    live.delete(this);
    try {
      this.#post({ kind: "close" });
    } catch {
      // port closed: the worker is done
    }
    // The worker kills through its ChildProcess handle, which knows whether it was reaped.
    const deadline = Date.now() + REAP_MS;
    while (!this.#exited) {
      const m = this.#next(deadline);
      if (!m) {
        // The worker does not answer: fall back to the pid.
        this.kill();
        break;
      }
      if (m.kind === "spawned") this.#pid = m.pid;
      if (m.kind === "exit" || m.kind === "failed") this.#exited = true;
    }
    this.#port?.close();
    void worker.terminate();
  }
}
