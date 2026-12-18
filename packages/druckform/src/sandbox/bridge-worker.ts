/**
 * Worker thread in druckform's process that owns one restricted child process. The main
 * thread blocks in `Atomics.wait` during a call; this worker relays every child message to
 * it and wakes it up. A restricted child cannot start workers itself, hence this side.
 */
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import type { Readable, Writable } from "node:stream";
import v8 from "node:v8";
import { workerData } from "node:worker_threads";
import {
  ANSWER_FD,
  type BridgeData,
  CALL_FD,
  EXITED,
  type FromWorker,
  frame,
  SEQ,
  type ToWorker,
} from "./messages.js";

const data = workerData as BridgeData;
const seq = new Int32Array(data.signal);
const port = data.port;

function post(msg: FromWorker): void {
  port.postMessage(msg);
  Atomics.add(seq, SEQ, 1);
  Atomics.notify(seq, SEQ);
}

/** Largest callback request accepted; real ones are a name and a few short strings. */
const MAX_FRAME = 64 * 1024 * 1024;
/** A request was sent and its reply has not come yet. */
let inCall = false;
/** A callback was relayed and druckform has not answered it yet. */
let awaitingAnswer = false;
/** The child broke the protocol: it is being killed, nothing more is relayed. */
let stopped = false;

/**
 * Kills the child for a message it was not allowed to send. Nothing is relayed or kept, so a
 * child cannot pile up data in druckform's process while no call reads it.
 */
function violation(what: string): void {
  if (stopped) return;
  stopped = true;
  post({ kind: "violation", message: what });
  child.kill("SIGKILL");
}

// V8 prints its out-of-memory message to stderr before a long native stack.
const OUT_OF_MEMORY = /heap out of memory|Reached heap limit/;
let stderrTail = "";
let outOfMemory = false;
let exited = false;

function toStderr(chunk: Buffer): void {
  try {
    fs.writeSync(2, chunk);
  } catch {
    // druckform's stderr is gone; nothing to report to.
  }
}

let child: ChildProcess;
try {
  child = spawn(data.command, data.args, {
    cwd: data.cwd,
    env: data.env,
    stdio: ["ignore", "pipe", "pipe", "ipc", "pipe", "pipe"],
    serialization: "advanced",
  });
} catch (e) {
  post({ kind: "failed", message: e instanceof Error ? e.message : String(e) });
  port.close();
  throw e;
}

if (child.pid !== undefined) post({ kind: "spawned", pid: child.pid });

child.on("error", (e) => {
  // Spawning failed (no exit follows), or a send to a dead child: the exit reports that.
  if (child.pid === undefined && !exited) {
    exited = true;
    post({ kind: "failed", message: e.message });
    port.close();
  }
});

child.stdout?.on("data", toStderr);
child.stderr?.on("data", (chunk: Buffer) => {
  toStderr(chunk);
  const joined = stderrTail + chunk.toString("utf8");
  if (OUT_OF_MEMORY.test(joined)) outOfMemory = true;
  stderrTail = joined.slice(-100);
});
child.on("message", (msg) => {
  if (stopped) return;
  if (!inCall) return violation("sent a message while no call was running");
  inCall = false;
  awaitingAnswer = false;
  post({ kind: "reply", msg });
});

const stdio = child.stdio as unknown as Array<Readable | Writable | null>;
const answers = stdio[ANSWER_FD] as Writable;
const calls = stdio[CALL_FD] as Readable;
answers.on("error", () => {});
calls.on("error", () => {});

// Callback requests: uint32 LE length, then a v8-serialized message. Chunks are joined only
// once a whole header or body is there, so reading stays linear in the bytes received.
let chunks: Buffer[] = [];
let have = 0;
let bodyLength: number | undefined;

function take(n: number): Buffer {
  const all = chunks.length === 1 ? (chunks[0] as Buffer) : Buffer.concat(chunks, have);
  const rest = all.subarray(n);
  chunks = rest.length > 0 ? [rest] : [];
  have = rest.length;
  return all.subarray(0, n);
}

calls.on("data", (chunk: Buffer) => {
  if (stopped) return;
  chunks.push(chunk);
  have += chunk.length;
  for (;;) {
    if (bodyLength === undefined) {
      if (have < 4) return;
      bodyLength = take(4).readUInt32LE(0);
      if (bodyLength > MAX_FRAME) {
        return violation(`sent a callback request longer than ${MAX_FRAME} bytes`);
      }
    }
    if (have < bodyLength) return;
    const body = take(bodyLength);
    bodyLength = undefined;
    if (!inCall) return violation("sent a message while no call was running");
    if (awaitingAnswer) return violation("asked for a callback before the last one was answered");
    awaitingAnswer = true;
    let msg: unknown;
    try {
      msg = v8.deserialize(body);
    } catch {
      msg = { malformed: true };
    }
    post({ kind: "callback", msg });
  }
});

// The exit is reported once the child's output is read (an out-of-memory message comes
// last), but not later than shortly after the exit: a program the child started may hold
// its pipes open.
let exitInfo: { code: number | null; signal: string | null } | undefined;
function reportExit(): void {
  if (exited || !exitInfo) return;
  exited = true;
  post({ kind: "exit", ...exitInfo, outOfMemory });
  port.close();
}
child.on("exit", (code, signal) => {
  // At once, before the notice: the main thread must not signal a reaped (reusable) pid.
  Atomics.store(seq, EXITED, 1);
  exitInfo = { code, signal };
  setTimeout(reportExit, 300).unref();
});
child.on("close", reportExit);

port.on("message", (m: ToWorker) => {
  if (m.kind === "send") {
    inCall = true;
    try {
      child.send(m.msg, (err) => {
        if (err && !child.killed) child.kill("SIGKILL");
      });
    } catch (e) {
      // Not serializable: the call cannot go on, and the main thread waits for an answer.
      post({ kind: "failed", message: `A request could not be sent: ${(e as Error).message}` });
      child.kill("SIGKILL");
    }
  } else if (m.kind === "answer") {
    awaitingAnswer = false;
    let bytes: Buffer;
    try {
      bytes = frame(m.msg);
    } catch (e) {
      bytes = frame({
        id: m.msg.id,
        ok: false,
        message: `The answer cannot be sent: ${e instanceof Error ? e.message : String(e)}`,
      });
    }
    answers.write(bytes);
  } else {
    child.kill("SIGKILL");
  }
});
