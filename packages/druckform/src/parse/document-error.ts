import type { Finding } from "../sdk/types.js";

/** A document-level problem (bad include, missing file, cycle…) tied to a file and line. */
export class DocumentError extends Error {
  constructor(
    message: string,
    readonly file?: string,
    readonly line?: number,
  ) {
    super(message);
    this.name = "DocumentError";
  }
}

export function documentErrorToFinding(e: DocumentError): Finding {
  return {
    severity: "error",
    component: "document",
    message: e.message,
    ...(e.file !== undefined && { file: e.file }),
    ...(e.line !== undefined && { line: e.line }),
  };
}
