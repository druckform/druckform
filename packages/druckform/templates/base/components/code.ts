import { type Component, z } from "@druckform/core";

const opt = z.string().optional();

export const schema = z.object({
  src: z.string(),
  lang: opt,
  lines: opt,
  highlight: opt,
  numbers: opt,
});

export const meta = {
  name: "code",
  description:
    "Code from a file, highlighted: src (relative to this file), lang, lines (10-40), highlight (3,5-7), numbers.",
  acceptsChildren: false,
  codeData: true,
  example: '::code{src="deploy/nginx.conf" lang=nginx lines="10-40" highlight="12"}',
};

// The engine reads the file and typesets it with block:codeblock; this never runs for ::code.
export const render: Component<typeof schema> = () => {
  throw new Error("code: rendered by the engine (::code{src=...})");
};
