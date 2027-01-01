/** A failure while a diagram is rendered; `component` is what its finding names. */
export class DiagramError extends Error {
  constructor(
    readonly component: "mermaid" | "plantuml" | "style",
    message: string,
  ) {
    super(message);
  }
}
