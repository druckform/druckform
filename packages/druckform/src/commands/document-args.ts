import path from "node:path";
import { isSameFile } from "../latex/output-file.js";

/** An option as yargs gives it: a list when it was written more than once. */
type Option = string | string[] | undefined;

export interface DocumentArgs {
  document?: string | undefined;
  in?: Option;
  out?: Option;
  assets?: string | undefined;
}

function once(value: Option, name: string): string | undefined {
  if (Array.isArray(value)) throw new Error(`Give --${name} only once.`);
  return value;
}

/** The document, named on the command line or with `--in`. Throws an Error with a message for the user. */
export function inputPath(
  args: Pick<DocumentArgs, "document" | "in">,
  command: "render" | "lint",
): string {
  const option = once(args.in, "in");
  if (args.document !== undefined && option !== undefined) {
    throw new Error(
      `Name the document once: either \`druck ${command} ${args.document}\` or \`--in ${option}\`.`,
    );
  }
  const file = args.document ?? option;
  if (file === undefined) {
    throw new Error(`Name the document, e.g. \`druck ${command} offer.md\`.`);
  }
  return file;
}

/** Paths for `render`: the PDF goes next to the document, the images are looked up there. */
export function renderPaths(args: DocumentArgs): { in: string; out: string; assets: string } {
  const input = inputPath(args, "render");
  const { dir, name } = path.parse(input);
  // `||`: an empty value counts as not given.
  const out = once(args.out, "out") || path.join(dir, `${name}.pdf`);
  if (isSameFile(out, input)) {
    throw new Error(`The PDF would replace the document ${input}. Name another file with --out.`);
  }
  return { in: input, out, assets: args.assets ?? (dir || ".") };
}
