import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { paramsJsonSchema } from "../../src/component/json-schema.js";
import { loadTypeScriptComponent } from "../../src/component/typescript.js";

describe("paramsJsonSchema", () => {
  it("describes what an author writes: defaults are optional, unknown params are not allowed", () => {
    const schema = z.object({
      title: z.string(),
      tone: z.enum(["info", "warn"]).default("info"),
      note: z.string().optional(),
    });
    expect(paramsJsonSchema(schema)).toEqual({
      type: "object",
      properties: {
        title: { type: "string" },
        tone: { type: "string", enum: ["info", "warn"], default: "info" },
        note: { type: "string" },
      },
      required: ["title"],
      additionalProperties: false,
    });
  });

  it("keeps a loose object open", () => {
    expect(paramsJsonSchema(z.looseObject({ a: z.string() })).additionalProperties).not.toBe(false);
  });

  it("does not throw on a param JSON Schema cannot express", () => {
    const schema = z.object({ when: z.date(), n: z.string().transform(Number) });
    expect(paramsJsonSchema(schema).properties).toEqual({ when: {}, n: { type: "string" } });
  });
});

describe("zod in a component outside the package", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "druck-zod-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each(["zod", "zod/v4"])("resolves %s from this package", async (specifier) => {
    const file = path.join(dir, "thing.ts");
    fs.writeFileSync(
      file,
      `import { z } from "${specifier}";
export const schema = z.object({ tone: z.string().optional() });
export const meta = { name: "thing", description: "d", acceptsChildren: false, requiredTokens: [] };
export const render = () => "";
`,
    );
    const def = await loadTypeScriptComponent(file);
    expect(def.jsonSchema.properties).toEqual({ tone: { type: "string" } });
  });
});
