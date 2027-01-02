/**
 * Entry of a restricted process: evaluates component bundles and runs their `render` and
 * schema checks on request. Started with `--permission`; see `process.ts`.
 */
import fs from "node:fs";
import v8 from "node:v8";
import type { z } from "zod";
import { paramsJsonSchema } from "../component/json-schema.js";
import { guardParts } from "../component/part.js";
import { localChecks } from "../component/schema-checks.js";
import { tokenRefName } from "../sdk/token-ref.js";
import type { ComponentMeta, DocumentLayout, RenderCtx, SchemaChecks } from "../sdk/types.js";
import {
  ANSWER_FD,
  CALL_FD,
  type CallbackAnswer,
  type CtxData,
  type ErrorInfo,
  frame,
  type LoadResult,
  type Reply,
  type Request,
  sendableIssues,
} from "./messages.js";

interface ComponentModule {
  schema: z.ZodObject<z.ZodRawShape>;
  meta: ComponentMeta;
  render: (params: unknown, children: string, ctx: unknown, element?: unknown) => string;
  preamble?: string;
}

const loaded = new Map<number, { mod: ComponentModule; checks: SchemaChecks }>();
let lastCallback = 0;
const pause = new Int32Array(new SharedArrayBuffer(4));

/** The call being run; druckform sends one at a time. */
let running: number | undefined;

// druckform went away: nothing will ask again.
process.on("disconnect", () => process.exit(0));
process.on("message", (m: Request) => {
  void handle(m);
});
// An error nothing catches, e.g. a socket's denied connect without an `error` listener: it
// fails the running call instead of ending the process for every other component.
process.on("uncaughtException", unhandled);
process.on("unhandledRejection", unhandled);

// The child runs with --no-warnings, which hides Node's warnings about the permission flags
// themselves; a component's own warnings are still shown.
process.on("warning", (w) => {
  if (/^The flag --allow-/.test(w.message)) return;
  process.stderr.write(`(node:${process.pid}) ${w.name}: ${w.message}\n`);
});

function unhandled(e: unknown): void {
  if (running !== undefined) {
    reply({ id: running, ok: false, error: errorInfo(e) });
    return;
  }
  const { message } = errorInfo(e);
  process.stderr.write(`A component failed between calls: ${message}\n`);
}

function reply(r: Reply): void {
  if (r.id !== running) return;
  running = undefined;
  try {
    process.send?.(r);
  } catch (e) {
    process.send?.({
      id: r.id,
      ok: false,
      error: { message: `The component's result cannot be sent back: ${errorInfo(e).message}` },
    } satisfies Reply);
  }
}

async function handle(m: Request): Promise<void> {
  running = m.id;
  let r: Reply;
  try {
    r = { id: m.id, ok: true, value: await run(m) };
  } catch (e) {
    r = { id: m.id, ok: false, error: errorInfo(e) };
  }
  // Nothing is sent when an unhandled error already answered the call.
  reply(r);
}

interface ErrorLike {
  message?: unknown;
  code?: unknown;
  permission?: unknown;
  cause?: unknown;
}

/** The error's message, and the access denial it or one of its causes is (`fetch` nests it). */
function errorInfo(e: unknown): ErrorInfo {
  if (typeof e !== "object" || e === null) return { message: String(e) };
  const err = e as ErrorLike;
  let message = String(err.message ?? e);
  let denied: ErrorLike | undefined;
  let cause: unknown = err;
  for (let depth = 0; depth < 5 && typeof cause === "object" && cause !== null; depth++) {
    const c = cause as ErrorLike;
    if (c.code === "ERR_ACCESS_DENIED") {
      denied = c;
      break;
    }
    cause = c.cause;
  }
  if (denied && denied !== err) message = `${message}: ${String(denied.message)}`;
  const info = denied ?? err;
  return {
    message,
    ...(typeof info.code === "string" ? { code: info.code } : {}),
    ...(typeof info.permission === "string" ? { permission: info.permission } : {}),
  };
}

function component(key: number) {
  const c = loaded.get(key);
  if (!c) throw new Error(`No component was loaded as ${key}`);
  return c;
}

async function run(m: Request): Promise<unknown> {
  switch (m.type) {
    case "load":
      return load(m.id, m.source, m.code);
    case "render": {
      const { mod } = component(m.key);
      const validated = mod.schema.parse(m.params);
      const element = m.element as { kind: string } | undefined;
      return mod.render(
        validated,
        m.children,
        makeCtx(m.ctx, m.id),
        element?.kind === "document" ? guardParts(element as DocumentLayout) : element,
      );
    }
    case "check": {
      const { checks } = component(m.key);
      const [a, b] = m.args;
      if (m.op === "paramNames") return checks.paramNames();
      if (m.op === "issues") return sendableIssues(checks.issues(String(a), b));
      if (m.op === "required") return checks.required(String(a));
      return checks.parse(a);
    }
  }
}

async function load(id: number, source: string, code: string): Promise<LoadResult> {
  // The id keeps two loads of the same code apart, like the in-process loader's temp files.
  const text = `${code}\n// load ${id}\n//# sourceURL=${source}`;
  const mod = (await import(`data:text/javascript,${encodeURIComponent(text)}`)) as ComponentModule;
  if (!mod.schema || !mod.meta || !mod.render) {
    throw new Error(`Component ${source} must export schema, meta, and render`);
  }
  const jsonSchema = paramsJsonSchema(mod.schema);
  const derived = new Set<string>();
  for (const field of Object.values(mod.schema.shape ?? {})) {
    const t = tokenRefName(field);
    if (t) derived.add(t);
  }
  const requiredTokens = new Set([...(mod.meta.requiredTokens ?? []), ...derived]);
  loaded.set(id, { mod, checks: localChecks(mod.schema) });
  return {
    meta: { ...mod.meta, form: mod.meta.form ?? "container" },
    jsonSchema,
    requiredTokens: [...requiredTokens],
    ...(mod.preamble !== undefined ? { preamble: mod.preamble } : {}),
  };
}

function makeCtx(data: CtxData, call: number): RenderCtx {
  const cb =
    (name: string) =>
    (...args: unknown[]) =>
      callback(call, name, args);
  const { glossary, ...rest } = data;
  return {
    ...rest,
    token: cb("token") as RenderCtx["token"],
    color: cb("color") as RenderCtx["color"],
    asset: cb("asset") as RenderCtx["asset"],
    resolveSection: cb("resolveSection") as RenderCtx["resolveSection"],
    label: cb("label") as RenderCtx["label"],
    glossary: {
      hasGlossary: glossary.hasGlossary,
      entries: glossary.entries,
      keyOf: cb("glossary.keyOf") as RenderCtx["glossary"]["keyOf"],
      lookup: cb("glossary.lookup") as RenderCtx["glossary"]["lookup"],
      use: cb("glossary.use") as RenderCtx["glossary"]["use"],
      claimTargets: cb("glossary.claimTargets") as RenderCtx["glossary"]["claimTargets"],
    },
  };
}

/** Asks druckform to run a `ctx` function and blocks until it answers. */
function callback(call: number, name: string, args: unknown[]): unknown {
  const id = ++lastCallback;
  writeAll(CALL_FD, frame({ id, call, name, args }));
  const head = readExactly(ANSWER_FD, 4);
  const answer = v8.deserialize(readExactly(ANSWER_FD, head.readUInt32LE(0))) as CallbackAnswer;
  if (answer?.id !== id) {
    throw new Error(`druckform answered callback ${String(answer?.id)} instead of ${id}`);
  }
  if (!answer.ok) throw new Error(answer.message);
  return answer.value;
}

function isAgain(e: unknown): boolean {
  return (e as { code?: string }).code === "EAGAIN";
}

function writeAll(fd: number, bytes: Buffer): void {
  let done = 0;
  while (done < bytes.length) {
    try {
      done += fs.writeSync(fd, bytes, done, bytes.length - done);
    } catch (e) {
      if (!isAgain(e)) throw e;
      Atomics.wait(pause, 0, 0, 1);
    }
  }
}

function readExactly(fd: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    let n: number;
    try {
      n = fs.readSync(fd, buf, done, length - done, null);
    } catch (e) {
      if (!isAgain(e)) throw e;
      Atomics.wait(pause, 0, 0, 1);
      continue;
    }
    // druckform closed the channel: it is gone or stopped this process.
    if (n === 0) process.exit(1);
    done += n;
  }
  return buf;
}
