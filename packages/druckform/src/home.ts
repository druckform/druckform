import os from "node:os";
import path from "node:path";

/** Druckform's folder in the user's home: approvals, installed kits, user-wide kit list. */
export function druckformHome(): string {
  const set = process.env.DRUCKFORM_HOME;
  if (set) return path.resolve(set);
  return path.join(os.homedir(), ".druckform");
}
