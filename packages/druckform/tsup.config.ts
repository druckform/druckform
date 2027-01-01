import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: { index: "src/index.ts" },
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
  },
  {
    entry: { cli: "src/cli.ts" },
    format: ["esm"],
    dts: false,
    sourcemap: true,
    banner: { js: "#!/usr/bin/env node" },
  },
  {
    // The restricted process may read only its own script: no shared chunks, zod inside.
    entry: {
      "sandbox-child": "src/sandbox/child.ts",
      "sandbox-bridge": "src/sandbox/bridge-worker.ts",
    },
    format: ["esm"],
    dts: false,
    sourcemap: false,
    noExternal: ["zod"],
    splitting: false,
  },
]);
