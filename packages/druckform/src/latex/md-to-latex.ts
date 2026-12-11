import MarkdownIt from "markdown-it";
import { inlineDirectivePlugin } from "./inline-directive.js";
import { type EmitOpts, tokensToLatex } from "./tokens-to-latex.js";

/** The configured markdown-it instance; shared so other passes parse exactly as rendering does. */
export const markdown = new MarkdownIt({ html: false, linkify: true });
markdown.use(inlineDirectivePlugin);

/**
 * Convert a Markdown text node to LaTeX. Inline marks are emitted directly;
 * block-level elements are dispatched to the active template's `block:*`
 * components so they can be overridden through the template extension chain.
 */
export function mdToLatex(src: string, opts: EmitOpts): string {
  return tokensToLatex(markdown.parse(src, {}), opts);
}
