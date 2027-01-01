/** A missing external render tool; callers turn it into a finding instead of a crash. */
export class MissingToolError extends Error {}

/** Error for a missing external render tool, pointing at the Docker escape hatch. */
export function missingToolError(tool: string): Error {
  return new MissingToolError(
    `'${tool}' not found — install it, or set DRUCK_ENGINE=docker (or pass --engine docker) to render in the bundled container.`,
  );
}
