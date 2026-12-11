import type { Finding } from "../sdk/types.js";

/** `[severity] component file:line: message`; file and line are omitted when unknown. */
export function formatFinding(f: Finding): string {
  const loc = f.file ? ` ${f.file}${f.line ? `:${f.line}` : ""}` : f.line ? `:${f.line}` : "";
  return `[${f.severity}] ${f.component}${loc}: ${f.message}`;
}
