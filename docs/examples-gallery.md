# Examples gallery

The `examples` template extends `base` and ships one canonical, copy-pasteable component override: `fancy-table`. It demonstrates overriding a reserved `block:` component that receives a structured element payload.

`examples` inherits `base`'s document shell and its whole prose component library (`callout` and its aliases, `figure`, `ref`, `list-of-figures`, `list-of-tables`, `pagebreak`, `landscape`, `pullquote`, `deflist`, `metadata`, `badge`, `footnote`) unchanged — the sections below show each of those using their own `meta.example`/`example` field verbatim. A test (`tests/integration/examples-gallery-drift.test.ts`) diffs every snippet on this page against the resolved component's example, so drift here fails CI rather than going unnoticed.

To use `fancy-table` as a starting point for your own override, copy it into your own template's `components/` directory, rename `meta.name`, then run `druck doctor` and `druck preview-component` to verify it is wired up correctly.

---

## fancy-table: `block:table` structured element override

Demonstrates: overriding a reserved `block:` component that receives a structured `BlockElement` payload instead of children. The component reads `element.alignments`, `element.header`, and `element.rows` to produce a `tabularx` table with booktabs rules.

```ts
import type { BlockElement, RenderCtx } from "@druckform/core";
import { z } from "zod";

export const schema = z.object({});
export const meta = { name: "block:table", description: "Booktabs table with a shaded header", acceptsChildren: false };
export const preamble = ["\\usepackage{tabularx}", "\\usepackage{booktabs}", "\\usepackage{array}"].join("\n");

function col(a: "left" | "center" | "right" | null): string {
  if (a === "center") return ">{\\centering\\arraybackslash}X";
  if (a === "right") return ">{\\raggedleft\\arraybackslash}X";
  return ">{\\raggedright\\arraybackslash}X";
}

export function render(
  _p: unknown,
  _c: string,
  _ctx: RenderCtx,
  element?: BlockElement,
): string {
  if (!element || element.kind !== "table") return "";
  const cols = element.alignments.map(col).join("");
  const header = `${element.header.map((c) => `\\textbf{${c}}`).join(" & ")} \\\\`;
  const body = element.rows.map((r) => `${r.join(" & ")} \\\\`).join("\n");
  return [
    `\\begin{tabularx}{\\linewidth}{${cols}}`,
    "\\toprule",
    header,
    "\\midrule",
    body,
    "\\bottomrule",
    "\\end{tabularx}",
  ].join("\n");
}
```

---

## callout (and its aliases `note` / `tip` / `warning` / `danger` / `infobox`)

From `base`'s `components/callout.ts` (`meta.example`):

```
:::callout{variant="warn" title="Heads up"}
Body
:::
```

The aliases invoke the same component under a friendlier name with the variant preset, e.g. `:::warning{title="Heads up"}` … `:::`.

## figure

From `base`'s `components/figure.ts` (`meta.example`):

```
:::figure{caption="System overview" id="arch"}
![](diagram.png)
:::
```

## ref

From `base`'s `components/ref.ts` (`example`):

```
See :ref[arch] for the layout.
```

## list-of-figures

From `base`'s `components/list-of-figures.component.yaml` (`example`):

```
::list-of-figures
```

## list-of-tables

From `base`'s `components/list-of-tables.component.yaml` (`example`):

```
::list-of-tables
```

## pagebreak

From `base`'s `components/pagebreak.component.yaml` (`example`):

```
::pagebreak
```

## landscape

From `base`'s `components/landscape.component.yaml` (`example`):

```
:::landscape
A wide table or diagram.
:::
```

Puts the enclosed content on landscape pages; each block starts and ends on a new page.

## pullquote

From `base`'s `components/pullquote.component.yaml` (`example`):

```
:::pullquote{attribution="Ada Lovelace"}
The Analytical Engine weaves algebraic patterns.
:::
```

## deflist

From `base`'s `components/deflist.ts` (`meta.example`):

```
::deflist{pairs="Token=A named style value; Template=A named set of components"}
```

## metadata

From `base`'s `components/metadata.ts` (`meta.example`):

```
::metadata{pairs="Client=Acme GmbH; Date=2026-08-17; Status=Draft"}
```

## changelog

From `base`'s `components/changelog.ts` (`meta.example`):

```
::changelog
```

The table comes from the frontmatter `changelog:` list (see `docs/authoring.md`).

## term

From `base`'s `components/term.ts` (`meta.example`):

```
The :term[API] is documented.
```

The definition comes from a file named in the frontmatter `glossary:` (see `docs/authoring.md`).

## glossary

From `base`'s `components/glossary.ts` (`meta.example`):

```
::glossary{pages=true}
```

Lists the terms marked with `:term`; it emits no heading.

## badge

From `base`'s `components/badge.component.yaml` (`example`):

```
Status: :badge[DRAFT]
```

## footnote

From `base`'s `components/footnote.component.yaml` (`example`):

```
The figure is provisional:footnote[Measured on 2026-08-17.].
```

---

The sections below are the components of the bundled kit `@druckform/consulting-kit`. Any template can use them: add `use: [consulting]` to the document's frontmatter (see [Kits](authoring.md#kits)). Each snippet is copied verbatim from that component's `example`/`meta.example`.

## finding

From `kits/consulting/components/finding.ts` (`meta.example`):

```
:::finding{severity="high" id="F-01" title="Secrets recoverable from CI logs"}
:::impact
Credentials are recoverable by anyone with read access.
:::
:::
```

## impact

From `kits/consulting/components/impact.component.yaml` (`example`):

```
:::impact
Credentials are recoverable by anyone with read access.
:::
```

## evidence

From `kits/consulting/components/evidence.component.yaml` (`example`):

```
:::evidence
- `.github/workflows/deploy.yml:42` echoes `$DEPLOY_TOKEN`
:::
```

## recommendation

From `kits/consulting/components/recommendation.component.yaml` (`example`):

```
:::recommendation
Mask the variable in CI and rotate the token.
:::
```

## findings-summary

From `kits/consulting/components/findings-summary.component.yaml` (`example`):

```
::findings-summary
```

## exec-summary

From `kits/consulting/components/exec-summary.component.yaml` (`example`):

```
:::exec-summary
The engagement identified three issues, one of them high severity.
:::
```

## appendix

From `kits/consulting/components/appendix.component.yaml` (`example`):

```
::appendix
```

---

Copy `fancy-table` into your template's `components/`, rename `meta.name`, run `druck doctor` and `druck preview-component`. For the prose library components above, run `druck components --template base --json` (or `druck components --template base --use consulting --json` for the finding family) to confirm the exact params for the version you have installed.
