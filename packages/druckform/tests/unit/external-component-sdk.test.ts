import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
import { describe, expect, it } from "vitest";

// A template outside this package (DRUCKFORM_TEMPLATES_DIR, the Docker image's
// /opt/druckform-templates) cannot resolve our node_modules. The TS component
// loader inlines zod and @druckform/core and leaves every other bare import
// external, so the SDK entry must not reach any other package: the bundled
// component would fail with ERR_MODULE_NOT_FOUND. (Vitest resolves dynamic
// imports itself, so loading such a component in a test would not catch it.)
const here = path.dirname(fileURLToPath(import.meta.url));
const SDK_ENTRY = path.resolve(here, "../../src/index.ts");

describe("@druckform/core SDK entry", () => {
  it("bundles with no external package besides zod and Node built-ins", async () => {
    const external = new Set<string>();
    await esbuild.build({
      entryPoints: [SDK_ENTRY],
      bundle: true,
      format: "esm",
      platform: "node",
      write: false,
      plugins: [
        {
          name: "collect-externals",
          setup(build) {
            build.onResolve({ filter: /^[^./]/ }, (args) => {
              if (args.kind === "entry-point") return undefined;
              if (args.path === "zod" || args.path.startsWith("zod/")) return undefined;
              external.add(args.path);
              return { path: args.path, external: true };
            });
          },
        },
      ],
    });
    const builtins = new Set(builtinModules);
    const packages = [...external].filter(
      (p) => !p.startsWith("node:") && !builtins.has(p.split("/")[0] ?? p),
    );
    expect(packages).toEqual([]);
  });
});
