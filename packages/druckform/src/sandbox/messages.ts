/**
 * The channel between druckform and a restricted process.
 *
 * Requests and their final replies travel over Node's IPC channel (advanced serialization,
 * so `undefined` stays distinct from `null`). While a request runs, the child asks for `ctx`
 * callbacks over a pipe it writes synchronously (`CALL_FD`) and blocks reading the answer
 * from a second pipe (`ANSWER_FD`), because the component's `render` is synchronous.
 * Every message carries an id; replies name the id they answer.
 */
import v8 from "node:v8";
import type { MessagePort } from "node:worker_threads";
import type {
  ComponentMeta,
  FrontmatterValue,
  GlossaryEntry,
  Profile,
  SchemaIssues,
  StyleTokens,
} from "../sdk/types.js";
import type { Permissions } from "./permissions.js";

/** Child's fd it reads callback answers from. */
export const ANSWER_FD = 4;
/** Child's fd it writes callback requests to. */
export const CALL_FD = 5;

/** The `ctx` functions a child may call back, exactly. */
export const CALLBACK_NAMES = new Set([
  "token",
  "color",
  "asset",
  "resolveSection",
  "label",
  "glossary.keyOf",
  "glossary.lookup",
  "glossary.use",
  "glossary.claimTargets",
]);

/** The data part of `ctx` sent with a render call. */
export interface CtxData {
  style: StyleTokens;
  frontmatter: Record<string, string>;
  frontmatterData: Record<string, FrontmatterValue>;
  profile: Profile;
  includeDrafts: boolean;
  templateDir: string;
  refTypes: string[];
  directiveContent?: string;
  plainContext?: boolean;
  permissions: Permissions;
  glossary: { hasGlossary: boolean; entries: GlossaryEntry[] };
}

export type CheckOp = "paramNames" | "issues" | "required" | "parse";

/** druckform → child, over IPC. */
export type Request =
  | { id: number; type: "load"; source: string; code: string }
  | {
      id: number;
      type: "render";
      /** Id of the load request of the component. */
      key: number;
      params: unknown;
      children: string;
      ctx: CtxData;
      element: unknown;
    }
  | { id: number; type: "check"; key: number; op: CheckOp; args: unknown[] };

export interface ErrorInfo {
  message: string;
  code?: string;
  /** Node's `err.permission` for ERR_ACCESS_DENIED, e.g. "FileSystemRead". */
  permission?: string;
}

/** child → druckform, over IPC: the final answer to a request. */
export type Reply =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; error: ErrorInfo };

/** What a load request answers. */
export interface LoadResult {
  meta: ComponentMeta;
  jsonSchema: Record<string, unknown>;
  requiredTokens: string[];
  preamble?: string;
}

/** child → druckform, over `CALL_FD`: a `ctx` callback while request `call` runs. */
export interface CallbackRequest {
  id: number;
  call: number;
  name: string;
  args: unknown[];
}

/** druckform → child, over `ANSWER_FD`. */
export type CallbackAnswer =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string };

/** main thread → bridge worker. */
export type ToWorker =
  { kind: "send"; msg: Request } | { kind: "answer"; msg: CallbackAnswer } | { kind: "close" };

/** bridge worker → main thread. Child messages are relayed unchecked. */
export type FromWorker =
  | { kind: "spawned"; pid: number }
  | { kind: "reply"; msg: unknown }
  | { kind: "callback"; msg: unknown }
  | { kind: "exit"; code: number | null; signal: string | null; outOfMemory: boolean }
  | { kind: "failed"; message: string }
  /** The child sent something it may not; the worker is killing it. */
  | { kind: "violation"; message: string };

/** What the bridge worker gets as `workerData`. */
export interface BridgeData {
  /** Two Int32: at `SEQ` a counter the worker bumps after each message, at `EXITED` 1 once the child exited. */
  signal: SharedArrayBuffer;
  port: MessagePort;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

/** Index in `BridgeData.signal` of the message counter. */
export const SEQ = 0;
/** Index in `BridgeData.signal` of the flag set when the child has exited (and was reaped). */
export const EXITED = 1;

/** A length-prefixed (uint32 LE) v8-serialized message. */
export function frame(msg: unknown): Buffer {
  const body = v8.serialize(msg);
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
}

/** The issues with symbol path entries turned into strings: symbols cannot be sent. */
export function sendableIssues(issues: SchemaIssues | undefined): SchemaIssues | undefined {
  return issues?.map((i) => ({
    ...i,
    path: i.path.map((p) => (typeof p === "symbol" ? String(p) : p)),
  }));
}
