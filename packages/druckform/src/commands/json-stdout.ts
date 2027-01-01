/**
 * With `--json`, sends `console.log`, `info` and `debug` to stderr for the rest of the run.
 * Components run in this process, and their output must not mix with the JSON, which the
 * commands write with `process.stdout.write`.
 */
export function keepStdoutForJson(argv: Record<string, unknown>): void {
  if (argv.json !== true) return;
  console.log = console.error;
  console.info = console.error;
  console.debug = console.error;
}
