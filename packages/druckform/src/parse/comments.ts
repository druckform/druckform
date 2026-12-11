// Removes `<!-- … -->` comments before parsing, except inside fenced code,
// inline code spans and `:::raw` bodies. The returned `lineMap` gives, for each
// output line (0-based index), the 1-based line it started on in the input, so
// later stages can report true source lines.

// A backtick fence's info string cannot contain a backtick (CommonMark), so
// "```js``` text" is inline code, not a fence opener.
export const FENCE_OPEN_RE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
export const RAW_OPEN_RE = /^:::raw(?:\s|\{|$)/;
const CONTAINER_CLOSE_RE = /^:::\s*$/;

export function closesFence(line: string, fence: string): boolean {
  const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
  const run = m?.[1];
  return run !== undefined && run[0] === fence[0] && run.length >= fence.length;
}

// Index of the next `<!--` at or after `from` that is not inside a one-line
// inline code span, or -1.
function findCommentStart(seg: string, from: number): number {
  let k = from;
  while (k < seg.length) {
    if (seg[k] === "`") {
      let n = 1;
      while (seg[k + n] === "`") n++;
      const run = "`".repeat(n);
      let close = seg.indexOf(run, k + n);
      while (close >= 0 && seg[close + n] === "`") {
        // Closing run must be exactly n backticks; skip longer runs.
        let len = n;
        while (seg[close + len] === "`") len++;
        close = seg.indexOf(run, close + len);
      }
      k = close >= 0 ? close + n : k + n;
      continue;
    }
    if (seg.startsWith("<!--", k)) return k;
    k++;
  }
  return -1;
}

export function stripHtmlComments(src: string): {
  text: string;
  lineMap: number[];
  /** 1-based lines of `<!--` openers that never close (their text is kept). */
  unterminated: number[];
} {
  const unterminated: number[] = [];
  const lines = src.split("\n");
  const out: string[] = [];
  const lineMap: number[] = [];
  let fence: string | null = null;
  let raw = false;
  let i = 0;

  const emit = (text: string, origLine: number) => {
    out.push(text);
    lineMap.push(origLine);
  };

  while (i < lines.length) {
    const line = lines[i] ?? "";

    if (fence !== null) {
      if (closesFence(line, fence)) fence = null;
      emit(line, i + 1);
      i++;
      continue;
    }
    if (raw) {
      if (CONTAINER_CLOSE_RE.test(line)) raw = false;
      emit(line, i + 1);
      i++;
      continue;
    }
    const fenceOpen = FENCE_OPEN_RE.exec(line);
    if (fenceOpen) {
      fence = fenceOpen[1] ?? "```";
      emit(line, i + 1);
      i++;
      continue;
    }
    if (RAW_OPEN_RE.test(line)) {
      raw = true;
      emit(line, i + 1);
      i++;
      continue;
    }

    let seg = line;
    let from = 0;
    let last = i; // index of the line the scan is currently on
    let acc = "";
    let removed = false;
    for (;;) {
      const s = findCommentStart(seg, from);
      if (s < 0) {
        acc += seg.slice(from);
        break;
      }
      acc += seg.slice(from, s);
      let endLine = last;
      let e = seg.indexOf("-->", s + 4);
      if (e < 0) {
        for (let k = last + 1; k < lines.length && e < 0; k++) {
          const idx = (lines[k] ?? "").indexOf("-->");
          if (idx >= 0) {
            e = idx;
            endLine = k;
          }
        }
        if (e < 0) {
          acc += seg.slice(s); // unterminated: leave as text
          unterminated.push(last + 1);
          break;
        }
        seg = lines[endLine] ?? "";
      }
      from = e + 3;
      last = endLine;
      removed = true;
    }

    if (!removed) {
      emit(line, i + 1);
    } else if (acc.trim() === "") {
      for (let k = i; k <= last; k++) emit("", k + 1);
    } else {
      emit(acc, i + 1);
    }
    i = last + 1;
  }

  return { text: out.join("\n"), lineMap, unterminated };
}
