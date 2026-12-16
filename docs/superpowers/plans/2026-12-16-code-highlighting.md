# Code Highlighting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Colour fenced, file-included and inline code by language, with line numbers and marked lines.

**Architecture:** The engine highlights the code with highlight.js (through `lowlight`'s token tree) and turns the tokens into LaTeX macros: `src/code/`. The base `block:codeblock` component typesets that body in `fvextra`'s `Verbatim`. `::code{src=…}` and fenced code produce the same `codeblock` element. One findings function validates fences, `::code` and inline spans, for lint and render alike.

**Tech Stack:** TypeScript, markdown-it, lowlight 3 (highlight.js 11), LaTeX `fvextra`, Tectonic, vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-code-highlighting-design.md`

## Global Constraints

- Tectonic in the local and Docker engines; every new LaTeX package goes into `docker/tectonic-prewarm.tex` (`tests/integration/prewarm-sync.test.ts` enforces it).
- `src/index.ts` (the SDK entry) must not import `lowlight`, `highlight.js` or anything under `src/code/highlight.ts`; `tests/unit/external-component-sdk.test.ts` guards this.
- Highlighting only adds colour: no character, whitespace or line of the source may change, disappear or move.
- ```` ```mermaid ````, ```` ```plantuml ```` and ```` ```csv ```` inside `:::chart` keep their current behaviour.
- Test one file: `cd packages/druckform && pnpm exec vitest run <file> --coverage.enabled=false`. Full suite: `pnpm --filter @druckform/core test` (from the repo root).
- Before each commit: `pnpm biome check .` (read its output) and `pnpm -w build`. Stage by explicit path. Never commit `docs/comments.md`.
- Repo docs, specs, commits and changesets never mention where a feature request came from.

## Review Focus

1. Code full of characters special to TeX or `fvextra` (`\ { } % # $ & ~ ^ _`, a lone `{` inside a string token, a backslash at the end of a line): it must compile and print exactly as written. Task 3 adds a round-trip test, and Task 4 a real-compile block.
2. Fence info strings from other tools: ```` ```js title="app.js" ```` (Docusaurus) or ```` ```{r} ```` (R Markdown). The first is an unknown-attribute error that names the known attributes. The second (no language, a brace group) is not attributes and stays a plain block. Task 1 tests both.
3. Included files with CRLF line ends, tabs, a BOM, trailing blank lines, or no content at all. They print as written, minus the BOM and the trailing newlines. An empty file prints an empty block without crashing. Task 6 tests these.
4. `lines="10-40"` plus `highlight="12"`: the band must sit on the line numbered 12 in the PDF. This depends on how `fvextra` counts `highlightlines` with `firstnumber`. Task 4 renders it and looks at it.
5. Inline `` `x`{.sh}, more `` keeps the comma, and `` `x` {.sh} `` (with a space) does not consume the group. Task 5 tests both.

---

### Task 1: Fence info and attribute parsing

**Files:**
- Create: `packages/druckform/src/code/attrs.ts`
- Test: `packages/druckform/tests/unit/code-attrs.test.ts`

**Interfaces:**
- Consumes: `parseDirectiveAttributes(attrStr)` from `src/parse/directive-attrs.ts` (bare key → `"true"`); `attrLineContent(text)` from `src/latex/table-attrs.ts` (brace-balanced `{…}` → inner text).
- Produces:
  - `parseFenceInfo(info: string): { language: string | null; attrs: Record<string, string> }`. `attrs` is `{}` when there is no brace group.
  - `parseLineSet(text: string): number[] | { error: string }`, sorted and unique.
  - `parseLineRange(text: string): { from: number; to?: number } | { error: string }`.
  - `interface CodeOptions { highlight: number[]; numbers: boolean; firstLine: number }`.
  - `interface CodeIssue { severity: "error" | "warning"; message: string }`.
  - `FENCE_ATTRS = ["highlight", "numbers", "start"]`, `FILE_ATTRS = ["src", "lang", "lines", "highlight", "numbers"]`.
  - `codeOptions(attrs: Record<string, string>, where: { kind: "fence" | "file"; lineCount: number; firstLine: number; hasLines: boolean }): { options: CodeOptions; issues: CodeIssue[] }`.

- [ ] **Step 1: Write the failing tests** in `code-attrs.test.ts`:

```ts
expect(parseFenceInfo("python")).toEqual({ language: "python", attrs: {} });
expect(parseFenceInfo('python {highlight="3,5-7" numbers}')).toEqual({
  language: "python", attrs: { highlight: "3,5-7", numbers: "true" } });
expect(parseFenceInfo("{numbers}")).toEqual({ language: null, attrs: { numbers: "true" } });
expect(parseFenceInfo('js title="app.js"')).toEqual({ language: "js", attrs: {} }); // no braces: not attributes
expect(parseFenceInfo("{r}")).toEqual({ language: null, attrs: { r: "true" } });     // reported later as unknown attribute
expect(parseFenceInfo("")).toEqual({ language: null, attrs: {} });

expect(parseLineSet("3,5-7")).toEqual([3, 5, 6, 7]);
expect(parseLineSet(" 7, 3 ,3")).toEqual([3, 7]);
for (const bad of ["", "x", "3-", "7-5", "0", "3,,4"]) expect(parseLineSet(bad)).toHaveProperty("error");

expect(parseLineRange("10-40")).toEqual({ from: 10, to: 40 });
expect(parseLineRange("10-")).toEqual({ from: 10 });
expect(parseLineRange("-20")).toEqual({ from: 1, to: 20 });
for (const bad of ["", "a-b", "40-10", "0-3"]) expect(parseLineRange(bad)).toHaveProperty("error");

const fence = { kind: "fence" as const, lineCount: 10, firstLine: 1, hasLines: false };
expect(codeOptions({}, fence)).toEqual({ options: { highlight: [], numbers: false, firstLine: 1 }, issues: [] });
expect(codeOptions({ highlight: "3" }, fence).options.numbers).toBe(true);
expect(codeOptions({ highlight: "3", numbers: "false" }, fence).options.numbers).toBe(false);
expect(codeOptions({ start: "10", highlight: "12" }, fence).options).toEqual({ highlight: [12], numbers: true, firstLine: 10 });
expect(codeOptions({ highlight: "12" }, fence).issues).toEqual([
  { severity: "error", message: "highlight: line 12 is outside the code (lines 1-10)" }]);
expect(codeOptions({ highlight: "x" }, fence).issues[0]?.message).toBe(
  "highlight: 'x' is not a list of line numbers and ranges (e.g. 3,5-7)");
expect(codeOptions({ numbers: "yes" }, fence).issues[0]?.message).toBe("numbers must be true or false");
expect(codeOptions({ start: "0" }, fence).issues[0]?.message).toBe("start must be a whole number of 1 or more");
expect(codeOptions({ title: "a" }, fence).issues[0]?.message).toBe(
  "unknown attribute 'title' (known: highlight, numbers, start)");
const file = { kind: "file" as const, lineCount: 31, firstLine: 10, hasLines: true };
expect(codeOptions({ src: "a.py", lines: "10-40" }, file).options).toEqual({ highlight: [], numbers: true, firstLine: 10 });
expect(codeOptions({ src: "a.py", start: "3" }, file).issues[0]?.message).toBe(
  "unknown attribute 'start' (known: src, lang, lines, highlight, numbers)");
```

- [ ] **Step 2: Run them and see them fail.** Run `pnpm exec vitest run tests/unit/code-attrs.test.ts --coverage.enabled=false`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement `src/code/attrs.ts`.**
  - A brace group counts as attributes only if it is the last part of the info string after the first word, or the whole info string.
  - The printed lines are `firstLine … firstLine + lineCount - 1`.
  - Numbers default on when `highlight` is non-empty, or when `kind` is `"file"` and `hasLines` is true. An explicit `numbers` wins.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(code): fence info and attribute parsing`.

### Task 2: Languages

**Files:**
- Modify: `packages/druckform/package.json` (add `"lowlight": "^3.3.0"` to dependencies), `pnpm-lock.yaml`
- Create: `packages/druckform/src/code/languages.ts`
- Test: `packages/druckform/tests/unit/code-languages.test.ts`

**Interfaces:**
- Produces:
  - `PLAIN_LANGUAGES = ["text", "plain", "plaintext"]`.
  - `resolveLanguage(name: string): string | "plain" | undefined`. Returns the highlight.js language name, `"plain"` for a plain name, or `undefined` when unknown. Matching is case-insensitive, on names and aliases.
  - `languageFromFile(file: string): string | undefined`. Looks up the extension as an alias, plus `EXTRA_FILE_LANGUAGES = { Dockerfile: "dockerfile", Makefile: "makefile" }` on the base name. `.conf` stays `undefined`.
  - `lowlightInstance(): ReturnType<typeof createLowlight>`, created once with `all` languages (Ruling to record: `all` over `common`, because configuration formats such as nginx, apache and dockerfile are not in `common`).

- [ ] **Step 1: Write the failing tests:**

```ts
expect(resolveLanguage("Python")).toBe("python");
expect(resolveLanguage("py")).toBe("python");
expect(resolveLanguage("yml")).toBe("yaml");
expect(resolveLanguage("sh")).toBe("bash");
expect(resolveLanguage("dockerfile")).toBe("dockerfile");
expect(resolveLanguage("nginx")).toBe("nginx");
expect(resolveLanguage("TEXT")).toBe("plain");
expect(resolveLanguage("klingon")).toBeUndefined();
expect(languageFromFile("deploy/app.ts")).toBe("typescript");
expect(languageFromFile("x/settings.yml")).toBe("yaml");
expect(languageFromFile("Dockerfile")).toBe("dockerfile");
expect(languageFromFile("nginx.conf")).toBeUndefined();
expect(languageFromFile("README")).toBeUndefined();
```

- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Install and implement.** Run `pnpm --filter @druckform/core add lowlight@^3.3.0`, then write `languages.ts`.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(code): language lookup`.

### Task 3: Tokens to LaTeX

**Files:**
- Create: `packages/druckform/src/code/highlight.ts`
- Test: `packages/druckform/tests/unit/code-highlight.test.ts`

**Interfaces:**
- Consumes: `lowlightInstance()` and `resolveLanguage` from Task 2; `escapeTeX` from `src/sdk/tex.ts`.
- Produces:
  - `type CodeGroup = "Keyword" | "String" | "Comment" | "Number" | "Function" | "Type" | "Meta" | "Variable" | "Added" | "Removed"`.
  - `SCOPE_GROUPS: Record<string, CodeGroup>`, mapping highlight.js scope names (`keyword`, `built_in`, `string`, `comment`, `addition`, …) to groups. An unmapped scope prints in the text colour.
  - `highlightBlock(code: string, lang: string | undefined): string`: the body for `Verbatim` with `commandchars=\\\{\}`. A token is `\druckCode{<Group>}{<text>}`. Inside it, `\`, `{` and `}` are written as `\druckCodeBS{}`, `\druckCodeLB{}` and `\druckCodeRB{}`, and nothing else is escaped. A token that spans lines is closed and reopened on each line, so `fvextra` sees whole lines.
  - `highlightInline(code: string, lang: string | undefined): string`: for normal text mode. Same `\druckCode{<Group>}{…}` form, with the text through `escapeTeX`.
  - `stripCodeMarkup(latex: string): string`: the inverse of `highlightBlock`, for tests and for checking.

- [ ] **Step 1: Write the failing tests:**

```ts
const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");
for (const lang of ["python", "bash", "json", "latex", undefined]) {
  const src = `${ascii}\n  "{" \\\n\tend ü ß €\n`;
  expect(stripCodeMarkup(highlightBlock(src, lang))).toBe(src);   // round trip
}
expect(highlightBlock("def f(): pass", "python")).toContain("\\druckCode{Keyword}{def}");
expect(highlightBlock("# note", "python")).toContain("\\druckCode{Comment}{# note}");
expect(highlightBlock('x = "a{b}"', "python")).toContain(
  "\\druckCode{String}{\"a\\druckCodeLB{}b\\druckCodeRB{}\"}");
expect(highlightBlock("+add\n-del", "diff")).toContain("\\druckCode{Added}{+add}");
expect(highlightBlock("+add\n-del", "diff")).toContain("\\druckCode{Removed}{-del}");
const multi = highlightBlock('"""a\nb"""', "python");                    // string over two lines
expect(multi.split("\n").every((l) => (l.match(/\{/g) ?? []).length === (l.match(/\}/g) ?? []).length)).toBe(true);
expect(highlightBlock("plain {x}", undefined)).toBe("plain \\druckCodeLB{}x\\druckCodeRB{}");
expect(highlightInline("echo $HOME", "bash")).toContain("\\$");
expect(highlightInline("a_b", undefined)).toBe("a\\_b");
```

- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement `highlight.ts`.** Walk lowlight's hast tree, keeping a stack of groups (the innermost mapped scope wins). Write the line-splitting so that every output line balances its braces.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(code): highlight tokens to LaTeX`.

### Task 4: Highlighted fenced code blocks

**Files:**
- Modify: `packages/druckform/src/sdk/types.ts` (the `codeblock` element)
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (the `fence`/`code_block` case)
- Modify: `packages/druckform/templates/base/components/block-codeblock.ts`
- Modify: `docker/tectonic-prewarm.tex`
- Modify: existing tests that expect `lstlisting` (`tests/unit/tokens-to-latex.test.ts`, `tests/unit/block-components-simple.test.ts`, `tests/integration/gfm-render.test.ts`, and any others the suite names)
- Test: `packages/druckform/tests/unit/code-block.test.ts`, `packages/druckform/tests/integration/code-compile.test.ts`, fixture `packages/druckform/tests/fixtures/documents/code/compile-blocks.md`

**Interfaces:**
- Consumes: `parseFenceInfo` and `codeOptions` (Task 1); `resolveLanguage` (Task 2); `highlightBlock` (Task 3).
- Produces:
  - The element: `{ kind: "codeblock"; language: string | null; code: string; highlighted?: string; lang?: string; attrs: CodeOptions }`. The engine always sets `highlighted`, and sets `lang` only when the language resolved to a highlight.js language. `CodeOptions` moves to `sdk/types.ts`, and `attrs.ts` re-exports it.
  - Colours `druckCodeKeyword`, `druckCodeString`, `druckCodeComment`, `druckCodeNumber`, `druckCodeFunction`, `druckCodeType`, `druckCodeMeta`, `druckCodeVariable`, `druckCodeAdded`, `druckCodeRemoved` and `druckCodeHighlight`. The component preamble defines each with `\providecolor`, so a style token such as `codeKeyword` (compiled earlier as `druckCodeKeyword`) wins.
  - Macros `\druckCode{<Group>}{…}`, `\druckCodeBS`, `\druckCodeLB`, `\druckCodeRB`, and `\druckInlineCode` (default `\texttt{#1}`). All are defined in the `block:codeblock` preamble, which every template loads.

- [ ] **Step 1: Write the failing unit tests** in `code-block.test.ts`, composing with the base template as in `composer-gfm.test.ts`:

```ts
const tex = compose('```python {highlight="2" numbers}\nimport os\nx = 1\n```\n');
expect(tex).toContain("\\begin{Verbatim}[");
expect(tex).toContain("commandchars=\\\\\\{\\}");
expect(tex).toContain("highlightlines={2}");
expect(tex).toContain("numbers=left");
expect(tex).toContain("\\druckCode{Keyword}{import}");
expect(tex).toContain("\\usepackage{fvextra}");
expect(tex).not.toContain("lstlisting");
const plain = compose("```\na {b}\n```\n");
expect(plain).toContain("a \\druckCodeLB{}b\\druckCodeRB{}");
expect(plain).not.toContain("numbers=left");
expect(compose("```python {start=10 highlight=12}\na\nb\nc\n```\n")).toContain("firstnumber=10");
expect(compose("```mermaid\ngraph TD\n```\n")).not.toContain("\\begin{Verbatim}");  // diagrams unchanged
// the preamble falls back unless the style defines the colour
expect(tex).toContain("\\providecolor{druckCodeKeyword}{HTML}{");
expect(tex).toContain("\\@ifundefinedcolor{druckCodeHighlight}");
```

- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
  - `tokens-to-latex.ts`: build the element from `parseFenceInfo`, `codeOptions` (on errors, use the parsed defaults: findings stop render before this, see Task 7), `resolveLanguage` and `highlightBlock`.
  - `block-codeblock.ts`:
    - Set `\begin{Verbatim}[commandchars=\\\{\},breaklines,breakanywhere,obeytabs,tabsize=4,frame=single,fontsize=\small]`.
    - Add `numbers=left` when `attrs.numbers`, `firstnumber=<firstLine>` when it is not 1, and `highlightlines={…}` with `highlightcolor=druckCodeHighlight` when lines are marked.
    - Fall back to `element.code` escaped with the same three macros when `highlighted` is absent. That covers elements that third-party code builds itself.
    - The `druckCodeHighlight` fallback chain goes in the preamble, wrapped in `\makeatletter … \makeatother`: the style's colour, else `druckAccent!12!white`, else HTML `FFF3B0`. `\druckCode{Comment}` is italic.
  - Add `fvextra` to `docker/tectonic-prewarm.tex`.
  - Update the existing tests that pinned `lstlisting`, to the new environment and nothing more.
- [ ] **Step 4: Run the unit tests and the full suite.** Expected: PASS.
- [ ] **Step 5: Real compile.** `compile-blocks.md` holds:
  - one block each in Python, YAML, JSON, bash, Dockerfile and diff;
  - a block with every printable ASCII character, an unbalanced `"{"` string and a line ending in `\`;
  - a marked block long enough to cross a page break;
  - a block inside `:::callout` and one inside a list item;
  - a single line of 300 characters without spaces;
  - a block with `start=10 highlight=12`.

  Add `code-compile.test.ts`, which compiles it with Tectonic (`describe.skipIf(!hasTectonic)`, as in `chart-compile.test.ts`). Then render it to PDF and look at the pages (`pdftoppm -r 60 -png`):
  - colours present;
  - the band on line 12 of the `start=10` block (Review Focus 4); if `fvextra` counts from 1, convert in the component and record a Ruling;
  - the long line broken;
  - nothing past the margins.

  Expected: compile PASS, and the pages look right.
- [ ] **Step 6: Commit:** `feat(code): highlighted fenced code blocks`.

### Task 5: Inline code with a language

**Files:**
- Modify: `packages/druckform/src/latex/tokens-to-latex.ts` (the `code_inline` case and the text token after it)
- Test: `packages/druckform/tests/unit/code-inline.test.ts`; add an inline span to `compile-blocks.md`

**Interfaces:**
- Consumes: `highlightInline` (Task 3), `resolveLanguage` (Task 2).
- Produces:
  - `INLINE_LANG_RE = /^\{\.([A-Za-z0-9_+#-]+)\}/`, exported from `src/code/attrs.ts`. Task 7 uses it.
  - Inline code in normal contexts becomes `\druckInlineCode{…}`. Plain contexts (`opts.inHeading`, `opts.plainTerms`) keep `\texttt{…}`, without colour.

- [ ] **Step 1: Write the failing tests:**

```ts
expect(inline("Run `echo hi`{.sh} now")).toContain("\\druckInlineCode{\\druckCode{");
expect(inline("Run `echo hi`{.sh} now")).toContain("} now");
expect(inline("Run `echo hi`{.sh} now")).not.toContain("{.sh}");
expect(inline("`x`{.sh}, more")).toMatch(/\}, more$/);              // Review Focus 5
expect(inline("`x` {.sh}")).toContain("\\{.sh\\}");                  // a space: not consumed
expect(inline("`a_b`")).toBe("\\druckInlineCode{a\\_b}");            // no language: plain, via the macro
expect(inline("`x`{.klingon}")).toBe("\\druckInlineCode{x}");        // unknown: plain (lint warns)
expect(heading("# Use `ls`{.sh}")).toContain("\\texttt{ls}");        // plain context, group consumed
expect(heading("# Use `ls`{.sh}")).not.toContain("druckCode");
```

  (`inline` renders a paragraph through `mdToLatex` with the base template; `heading` does the same for a heading.)

- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** When the text token right after a `code_inline` matches `INLINE_LANG_RE`, use the language and drop the group from that text token's content.
- [ ] **Step 4: Run the tests, the full suite (update snapshots only where `\texttt` became `\druckInlineCode`, and check the diff says only that), and the compile test.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(code): inline code with a language`.

### Task 6: Code from a file (`::code{src=…}`)

**Files:**
- Create: `packages/druckform/src/code/source.ts`, `packages/druckform/templates/base/components/code.ts`
- Modify: `packages/druckform/src/sdk/types.ts` (`ComponentMeta.codeData?: boolean`), `packages/druckform/src/latex/composer.ts` (component dispatch)
- Test: `packages/druckform/tests/unit/code-source.test.ts`, `packages/druckform/tests/unit/code-directive.test.ts`; fixtures `packages/druckform/tests/fixtures/documents/code/{sub/part.md, sub/app.py, crlf.py, empty.py, nginx.conf}`; add `::code` cases to `compile-blocks.md`

**Interfaces:**
- Consumes: `codeOptions`, `parseLineRange` (Task 1); `languageFromFile`, `resolveLanguage` (Task 2); `highlightBlock` (Task 3); the element and component from Task 4; `isTodoDirective(name, components, "code")` from `src/parse/visibility.ts` for aliases (as charts use it).
- Produces:
  - `readCodeFile(block: ComponentBlock, params: Record<string, string>, fallbackDir: string): { code: string; firstLine: number; lineCount: number; file: string; lang?: string; langWarning?: string } | { error: string }`.
    - `src` resolves against the directive's file, else `fallbackDir`.
    - The BOM is dropped, `\r\n` becomes `\n`, and trailing newlines are removed; then `lines` is applied.
    - Errors: `code needs src="file"`, `cannot read '<src>'`, `lines: '<v>' is not a line range (e.g. 10-40, 10- or -20)`, `lines: <v> is outside the file (it has <n> lines)`.
    - `langWarning`: `cannot tell the language of '<src>' from its name; set lang=`.
  - `codeElement(block, params, fallbackDir, ctx…)`, in the composer: the `codeblock` element for a `::code` directive. The composer renders it with `block:codeblock`, never with the `code` component's own `render`.
  - Base `code` component: a zod schema with every `FILE_ATTRS` key as an optional string, `meta.codeData: true`, and a `render` that throws ("rendered by the engine"), like the chart component when no payload is given.

- [ ] **Step 1: Write the failing tests:**

```ts
// code-source.test.ts
const r = readCodeFile(blockIn("sub/part.md", { src: "app.py", lines: "2-3" }), { src: "app.py", lines: "2-3" }, root);
expect(r).toMatchObject({ code: "line2\nline3", firstLine: 2, lineCount: 2, lang: "python" });
expect(readCodeFile(b, { src: "crlf.py" }, root)).toMatchObject({ code: "a\nb" });          // CRLF, BOM, trailing newlines
expect(readCodeFile(b, { src: "empty.py" }, root)).toMatchObject({ code: "", lineCount: 0 });
expect(readCodeFile(b, { src: "nginx.conf" }, root)).toMatchObject({ langWarning: "cannot tell the language of 'nginx.conf' from its name; set lang=" });
expect(readCodeFile(b, { src: "nginx.conf", lang: "nginx" }, root)).toMatchObject({ lang: "nginx" });
expect(readCodeFile(b, { src: "nope.py" }, root)).toEqual({ error: "cannot read 'nope.py'" });
expect(readCodeFile(b, { src: "app.py", lines: "2-99" }, root)).toEqual({ error: "lines: 2-99 is outside the file (it has 4 lines)" });
expect(readCodeFile(b, {}, root)).toEqual({ error: 'code needs src="file"' });
// code-directive.test.ts (compose)
const tex = compose('::code{src="sub/app.py" lines="2-3" highlight="3"}\n');
expect(tex).toContain("firstnumber=2");
expect(tex).toContain("numbers=left");
expect(tex).toContain("\\begin{Verbatim}");
```

  (`app.py` has 4 lines, `line1` … `line4`; `crlf.py` is a BOM, then `a\r\nb\r\n\r\n`. Write the fixtures to match.)

- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** `source.ts`, `code.ts` and the composer branch (`isCode = entry.def.meta.codeData === true && isTodoDirective(block.name, template.components, "code")`).
- [ ] **Step 4: Run the tests, the full suite and the compile test.** In the compile test, add `::code` with `lines` and `highlight`, and check the band in the PDF (Review Focus 4). Expected: PASS.
- [ ] **Step 5: Commit:** `feat(code): include code from a file`.

### Task 7: Findings, lint and render

**Files:**
- Create: `packages/druckform/src/parse/code-findings.ts`
- Modify: `packages/druckform/src/commands/lint.ts`, `packages/druckform/src/commands/render.ts` (next to `chartFindings`)
- Test: `packages/druckform/tests/unit/code-findings.test.ts`; integration cases in `tests/integration/lint.test.ts` and `tests/integration/render.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 2, 5 and 6 (`parseFenceInfo`, `codeOptions`, `resolveLanguage`, `INLINE_LANG_RE`, `readCodeFile`); the text-node walk pattern from `src/parse/glossary-usage.ts` (`markdown.parse(node.content, {})`, line = `node.sourceLine + token.map[0]`).
- Produces: `codeFindings(visibleDoc: ParsedDocument, components: ComponentMap): Finding[]`.
  - `component` is `"code"`. `file` is relative to the root, as in `chartFindings`.
  - It covers fences in text nodes, including fences inside container components' text. It skips `mermaid`, `plantuml`, and `csv` inside a chart.
  - It covers `::code` blocks and inline spans with an unknown language. The inline warning reads: `unknown language 'x'; the code is printed without colours`.

- [ ] **Step 1: Write the failing tests:**

```ts
expect(codeFindings(doc("# T\n\n```python {highlight=9}\na\n```\n"), CODE)).toEqual([
  { severity: "error", component: "code", message: "highlight: line 9 is outside the code (lines 1-1)", file: "index.md", line: 3 }]);
expect(messages(doc("```klingon\na\n```\n"))).toEqual(["unknown language 'klingon'; the code is printed without colours"]);
expect(messages(doc("Run `x`{.klingon}.\n"))).toEqual(["unknown language 'klingon'; the code is printed without colours"]);
expect(messages(doc('```js title="a.js"\nx\n```\n'))).toEqual([]);           // no braces: no attributes
expect(messages(doc('```js {title="a.js"}\nx\n```\n'))).toEqual(["unknown attribute 'title' (known: highlight, numbers, start)"]);
expect(messages(doc('::code{src="nope.py"}\n'))).toEqual(["cannot read 'nope.py'"]);
expect(messages(doc(':::internal\n::code{src="nope.py"}\n:::\n', { profile: "client" }))).toEqual([]);   // hidden: no file read
expect(messages(doc("```mermaid {x}\ngraph TD\n```\n"))).toEqual([]);
// included file: the finding carries the included file and its line
```

  Integration:
  - `druck lint` on a fixture with `highlight=9` in a one-line block: exit 1, and the message as above.
  - `render` on the same fixture stops before compiling. Use the existing "bad chart data stops render before compile" test as the model.

- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, and wire it into `lint.ts` and `render.ts` beside `chartFindings`. Render blocks on errors and passes warnings into `doc.findings`.
- [ ] **Step 4: Run the tests and the full suite.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(code): lint code attributes, files and languages`.

### Task 8: Docs, skills, end-to-end and changeset

**Files:**
- Modify: `docs/authoring.md` (new "Code" section after "Diagrams"), `docs/extending-druckform.md` (§6.1 codeblock element, colours and macros, `\druckInlineCode`, `code` with `meta.codeData`), `claude-plugin/skills/druckform/SKILL.md`, `claude-plugin/skills/druckform-authoring/SKILL.md`
- Modify: `tests/e2e/fixtures/consulting-document.md`, `tests/e2e/in-container.sh`; add `tests/e2e/fixtures/assets/example.py` (or next to the fixture, wherever the e2e render resolves relative files; check `in-container.sh`)
- Create: `.changeset/code-highlighting.md`

- [ ] **Step 1: E2E.**
  - Add to the consulting fixture:
    - a ```` ```python {highlight="2"} ```` block containing `E2E_CODE_MARK = 1`;
    - a `::code{src=…}` of a small file containing `E2E_FILE_MARK`;
    - an inline `` `E2E_INLINE_MARK`{.sh} ``.
  - Assert the three marks in the PDF text in `in-container.sh`, next to the chart assertions.
  - Run `druck lint` and `render` on the fixture locally. Expected: no findings, and the marks show up in `pdftotext`.
- [ ] **Step 2: Docs.**
  - Write the authoring "Code" section: the syntax for all three kinds, the attribute tables from the spec, colours with token names, lint messages, and examples.
  - Update the extending guide and both skills.
- [ ] **Step 3: Changeset.** Minor bump, with a **Breaking changes** section listing the three from the spec:
  - `listings` → `fvextra`;
  - `code` is a base component;
  - a `{…}` group after the fence language is read as attributes.
- [ ] **Step 4: Run biome, the build and the full suite.** Expected: PASS.
- [ ] **Step 5: Commit:** `docs(code): authoring guide, extension contract, skills, e2e and changeset`.
