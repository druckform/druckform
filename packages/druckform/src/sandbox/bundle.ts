import fs from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

export class BundleError extends Error {}

const _dir = path.dirname(fileURLToPath(import.meta.url));
// src layout: <pkg>/src/sandbox → ../index.ts ; bundled dist: <pkg>/dist → ./index.js
const DRUCKFORM_ENTRY =
  [
    path.resolve(_dir, "../index.ts"),
    path.resolve(_dir, "../index.js"),
    path.resolve(_dir, "index.js"),
  ].find((p) => fs.existsSync(p)) ?? path.resolve(_dir, "../index.js");
// Directory druckform's own bare imports (zod, ...) are resolved from.
const DRUCKFORM_DIR = path.dirname(DRUCKFORM_ENTRY);

const BUILTINS = new Set(builtinModules);

function isBuiltin(spec: string): boolean {
  if (spec.startsWith("node:")) return true;
  return BUILTINS.has(spec) || BUILTINS.has(spec.split("/")[0] ?? "");
}

function isInside(file: string, dir: string): boolean {
  const rel = path.relative(dir, file);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Bundle one component source file into a self-contained ESM string, in memory.
 * Every file included must lie (after symlink resolution) inside `limitDir`;
 * only druckform itself (`@druckform/core`) and zod are the exception. Node
 * built-ins stay external. Nothing is written to disk.
 */
export async function bundleRestricted(sourcePath: string, limitDir: string): Promise<string> {
  const realLimit = fs.realpathSync(limitDir);
  let realEntry: string;
  try {
    realEntry = fs.realpathSync(path.resolve(sourcePath));
  } catch {
    throw new BundleError(`Cannot read component file ${sourcePath}`);
  }
  if (!isInside(realEntry, realLimit)) {
    throw new BundleError(
      `Component file "${sourcePath}" is not inside ${realLimit}; kit and project code may only come from that folder`,
    );
  }
  // Files that belong to druckform / zod; their own imports resolve normally.
  const trusted = new Set<string>();

  const result = await esbuild
    .build({
      entryPoints: [path.resolve(sourcePath)],
      bundle: true,
      format: "esm",
      platform: "node",
      write: false,
      target: "node22",
      logLevel: "silent",
      plugins: [
        {
          name: "restrict-to-limit",
          setup(build) {
            build.onResolve({ filter: /.*/ }, async (args) => {
              if (args.kind === "entry-point" || args.pluginData?.skip) return undefined;
              const spec = args.path;
              if (isBuiltin(spec)) return { path: spec, external: true };

              const importerTrusted = trusted.has(args.importer);
              const fromDruckform =
                spec === "@druckform/core" || spec.startsWith("@druckform/core/")
                  ? true
                  : spec === "zod" || spec.startsWith("zod/");

              if (fromDruckform && !importerTrusted) {
                let file: string;
                if (spec === "@druckform/core") file = DRUCKFORM_ENTRY;
                else {
                  const r = await build.resolve(spec, {
                    kind: args.kind,
                    resolveDir: DRUCKFORM_DIR,
                    pluginData: { skip: true },
                  });
                  if (r.errors.length > 0) {
                    throw new BundleError(`Cannot resolve "${spec}" from druckform`);
                  }
                  file = r.path;
                }
                trusted.add(file);
                return { path: file };
              }

              const r = await build.resolve(spec, {
                kind: args.kind,
                importer: args.importer,
                resolveDir: args.resolveDir,
                pluginData: { skip: true },
              });
              if (r.errors.length > 0) {
                const bare = !spec.startsWith(".") && !path.isAbsolute(spec);
                if (bare) {
                  throw new BundleError(
                    `Cannot resolve package "${spec}" inside ${realLimit}; it must be installed in the limit folder`,
                  );
                }
                throw new BundleError(
                  `Cannot resolve import "${spec}" from ${args.importer}: ${r.errors[0]?.text ?? ""}`,
                );
              }
              if (r.external) return { path: r.path, external: true };
              if (importerTrusted) {
                trusted.add(r.path);
                return { path: r.path };
              }
              let real: string;
              try {
                real = fs.realpathSync(r.path);
              } catch {
                real = r.path;
              }
              if (!isInside(real, realLimit)) {
                const bare = !spec.startsWith(".") && !path.isAbsolute(spec);
                throw new BundleError(
                  bare
                    ? `Package "${spec}" is not installed inside ${realLimit}; kit and project code may only bundle files from that folder`
                    : `Import "${spec}" leaves ${realLimit}; kit and project code may only import files from that folder`,
                );
              }
              return { path: r.path };
            });
          },
        },
      ],
    })
    .catch((e: unknown) => {
      if (e instanceof BundleError) throw e;
      const errs = (e as { errors?: { text: string }[] }).errors;
      const text = errs?.map((x) => x.text).join("\n");
      throw new BundleError(text || (e instanceof Error ? e.message : String(e)));
    });

  const code = result.outputFiles[0]?.text;
  if (!code) throw new BundleError(`esbuild produced no output for ${sourcePath}`);
  return code;
}
