/**
 * Where a component printed its content: for each copy of `children` in `latex`, the number of
 * lines before the line it starts in. Empty when `children` is not there in one piece.
 * A copy that fills whole lines counts before one inside a line, which may be the same text by
 * coincidence, such as a title or a part of a command.
 */
export function copiesOf(latex: string, children: string): number[] {
  if (children === "") return [];
  const copies: Array<{ line: number; whole: boolean }> = [];
  let line = 0;
  let from = 0;
  for (;;) {
    const start = latex.indexOf(children, from);
    if (start < 0) break;
    const end = start + children.length;
    line += newlines(latex.slice(from, start));
    const whole =
      (start === 0 || latex[start - 1] === "\n") && (end === latex.length || latex[end] === "\n");
    copies.push({ line, whole });
    // A coincidence inside a line may overlap the real copy; whole lines are one.
    from = whole ? end : start + 1;
    line += newlines(latex.slice(start, from));
  }
  const whole = copies.filter((c) => c.whole);
  return (whole.length > 0 ? whole : copies).map((c) => c.line);
}

function newlines(text: string): number {
  return text.split("\n").length - 1;
}
