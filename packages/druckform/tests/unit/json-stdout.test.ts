import { afterEach, describe, expect, it } from "vitest";
import { keepStdoutForJson } from "../../src/commands/json-stdout.js";

const { log, info, debug } = console;
afterEach(() => {
  Object.assign(console, { log, info, debug });
});

describe("keepStdoutForJson", () => {
  it("sends the console's output to stderr with --json", () => {
    keepStdoutForJson({ json: true });
    expect([console.log, console.info, console.debug]).toEqual(Array(3).fill(console.error));
  });

  it.each([{}, { json: false }])("changes nothing with %j", (argv) => {
    keepStdoutForJson(argv);
    expect([console.log, console.info, console.debug]).toEqual([log, info, debug]);
  });
});
