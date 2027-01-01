import fsSync from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import esbuild from "esbuild";
import type { z } from "zod";
import { tokenRefName } from "../sdk/token-ref.js";
import type { ComponentDef, ComponentMeta } from "../sdk/types.js";
import { paramsJsonSchema } from "./json-schema.js";
import { assertValidPart, guardParts } from "./part.js";
import { localChecks } from "./schema-checks.js";

// Monotonic counter ensuring temp filenames are unique even when many components
// in the same directory are bundled concurrently (e.g. resolveTemplate's
// Promise.all), where Date.now() alone collides within a single millisecond.
let tmpCounter = 0;

// The two deps every component may import are resolved against THIS package, so a
// component in a project or kit outside this package (which cannot resolve upward
// to our node_modules) still finds them. @druckform/core is inlined; zod is
// imported by absolute URL, so all components share one copy — inlining it costs
// about 1 MB per component. Everything else stays external (see the plugin below).
const require_ = createRequire(import.meta.url);
const _loaderDir = path.dirname(fileURLToPath(import.meta.url));
// src layout: <pkg>/src/component → ../index.ts ; bundled dist: <pkg>/dist → ./index.js
const DRUCKFORM_ENTRY =
  [
    path.resolve(_loaderDir, "../index.ts"),
    path.resolve(_loaderDir, "../index.js"),
    path.resolve(_loaderDir, "index.js"),
  ].find((p) => fsSync.existsSync(p)) ?? path.resolve(_loaderDir, "../index.js");

export async function loadTypeScriptComponent(tsPath: string): Promise<ComponentDef> {
  // Bundle the TS component to a temp ESM file in memory
  const result = await esbuild.build({
    entryPoints: [tsPath],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    target: "node22",
    // Inline druckform (resolved from THIS package); leave all other bare
    // imports external so we don't bundle unrelated node_modules.
    alias: { "@druckform/core": DRUCKFORM_ENTRY },
    plugins: [
      {
        name: "externalize-non-blessed",
        setup(build) {
          build.onResolve({ filter: /^[^./]/ }, (args) => {
            if (args.kind === "entry-point") return undefined;
            if (args.path === "zod" || args.path.startsWith("zod/")) {
              return { path: pathToFileURL(require_.resolve(args.path)).href, external: true };
            }
            if (args.path === "@druckform/core" || args.path.startsWith("@druckform/core/")) {
              return undefined; // let alias + normal resolution bundle these
            }
            return { path: args.path, external: true };
          });
        },
      },
    ],
  });

  const code = result.outputFiles[0]?.text;
  if (!code) throw new Error(`esbuild produced no output for ${tsPath}`);

  // Write to a temp file and import (data URL import not reliable for all deps).
  // The file is placed next to the original source (not in os.tmpdir()) because
  // bundled code may contain relative imports that are resolved against the
  // file's location — placing it beside the source ensures those paths still
  // resolve correctly.
  // resolve, not join: import() would read a relative path as a package name.
  const tmpFile = path.resolve(
    path.dirname(tsPath),
    `.druckform-tmp-${process.pid}-${Date.now()}-${tmpCounter++}.mjs`,
  );
  const fs = await import("node:fs/promises");
  await fs.writeFile(tmpFile, code, "utf8");

  try {
    const mod = (await import(tmpFile)) as {
      schema: z.ZodObject<z.ZodRawShape>;
      meta: ComponentMeta;
      render: (params: unknown, children: string, ctx: unknown, element?: unknown) => string;
      preamble?: string;
    };

    if (!mod.schema || !mod.meta || !mod.render) {
      throw new Error(`Component ${tsPath} must export schema, meta, and render`);
    }

    const jsonSchema = paramsJsonSchema(mod.schema);

    const derivedTokens = new Set<string>();
    for (const field of Object.values(mod.schema.shape ?? {})) {
      const t = tokenRefName(field);
      if (t) derivedTokens.add(t);
    }
    const requiredTokens = new Set([...(mod.meta.requiredTokens ?? []), ...derivedTokens]);

    const def: ComponentDef = {
      meta: { ...mod.meta, form: mod.meta.form ?? "container" },
      schema: mod.schema,
      checks: localChecks(mod.schema),
      jsonSchema,
      render: (params, children, ctx, element) => {
        const validated = mod.schema.parse(params);
        return mod.render(
          validated,
          children,
          ctx,
          element?.kind === "document" ? guardParts(element) : element,
        );
      },
      requiredTokens,
      ...(mod.preamble !== undefined ? { preamble: mod.preamble } : {}),
    };
    assertValidPart(def, tsPath);
    return def;
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}
