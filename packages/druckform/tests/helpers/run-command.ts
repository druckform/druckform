import { vi } from "vitest";

/** Runs a command with --json and returns its output and exit code. */
export async function run<T>(
  command: () => void | Promise<void>,
): Promise<{ out: T; code: number }> {
  let written = "";
  let code = 0;
  const write = vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    written += String(s);
    return true;
  });
  const stopped = new Error("exit");
  const exit = vi.spyOn(process, "exit").mockImplementation((n) => {
    code = Number(n ?? 0);
    throw stopped;
  });
  try {
    await command();
  } catch (err) {
    if (err !== stopped) throw err;
  } finally {
    write.mockRestore();
    exit.mockRestore();
  }
  return { out: JSON.parse(written) as T, code };
}
