import path from "node:path";

export interface DocumentArgs {
  document?: string | undefined;
  in?: string | undefined;
  out?: string | undefined;
  assets?: string | undefined;
}

/** The document, named on the command line or with `--in`. Throws an Error with a message for the user. */
export function inputPath(
  args: Pick<DocumentArgs, "document" | "in">,
  command: "render" | "lint",
): string {
  if (args.document !== undefined && args.in !== undefined) {
    throw new Error(
      `Name the document once: either \`druck ${command} ${args.document}\` or \`--in ${args.in}\`.`,
    );
  }
  const file = args.document ?? args.in;
  if (file === undefined) {
    throw new Error(`Name the document, e.g. \`druck ${command} offer.md\`.`);
  }
  return file;
}

/** Paths for `render`: the PDF goes next to the document, the images are looked up there. */
export function renderPaths(args: DocumentArgs): { in: string; out: string; assets: string } {
  const input = inputPath(args, "render");
  const { dir, name } = path.parse(input);
  const out = args.out ?? path.join(dir, `${name}.pdf`);
  // Compared as absolute paths, so `./a.md` and `a.md` are the same file.
  if (path.resolve(out) === path.resolve(input)) {
    throw new Error(`The PDF would replace the document ${input}. Name another file with --out.`);
  }
  return { in: input, out, assets: args.assets ?? (dir || ".") };
}
