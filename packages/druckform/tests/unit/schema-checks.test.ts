import { describe, expect, it } from "vitest";
import { z } from "zod";
import { localChecks } from "../../src/component/schema-checks.js";

const schema = z.object({ title: z.string(), n: z.coerce.number().optional() });

describe("localChecks", () => {
  const checks = localChecks(schema);

  it("lists the param names of an object", () => {
    expect(checks.paramNames()).toEqual(["title", "n"]);
  });

  it("reads through a transform, but not through other wrappers", () => {
    expect(localChecks(schema.transform((v) => v)).paramNames()).toEqual(["title", "n"]);
    expect(localChecks(schema.optional()).paramNames()).toBeUndefined();
  });

  it("reports why a value is rejected, as plain data", () => {
    const issues = localChecks(z.object({ n: z.number() })).issues("n", "x");
    expect(issues?.length).toBeGreaterThan(0);
    expect(issues?.[0]?.code).toBe("invalid_type");
    expect(issues?.[0]?.expected).toBe("number");
    expect(JSON.parse(JSON.stringify(issues))).toEqual(issues);
  });

  it("returns no issues for an accepted value", () => {
    expect(checks.issues("n", "3")).toEqual([]);
  });

  it("cannot tell when the check throws", () => {
    const boom = z.object({
      a: z.string().transform(() => {
        throw new Error("x");
      }),
    });
    expect(localChecks(boom).issues("a", "v")).toBeUndefined();
  });

  it("tells whether a param is required", () => {
    expect(checks.required("title")).toBe(true);
    expect(checks.required("n")).toBe(false);
  });

  it("parses, and throws with the zod message", () => {
    expect(checks.parse({ title: "t" })).toEqual({ title: "t" });
    expect(() => checks.parse({})).toThrow(/title/);
  });
});
