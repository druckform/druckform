import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach } from "vitest";

// The developer's own templates must not reach a test, nor a CLI process it starts.
Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");

// Nor the developer's ~/.druckform (kit lists, installed kits, approvals): each test file gets
// an empty druckform home. A test that sets its own keeps it; one that deletes it gets this one
// back before the next test.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-test-home-"));
process.env.DRUCKFORM_HOME = home;
beforeEach(() => {
  if (!process.env.DRUCKFORM_HOME) process.env.DRUCKFORM_HOME = home;
});
afterAll(() => {
  fs.rmSync(home, { recursive: true, force: true });
});
