---
template: base
use: [consulting]
title: E2E Consulting Assessment
---

:::exec-summary
Two findings, one high severity.
:::

::findings-summary

::pagebreak

:::finding{severity="high" id="F_01" title="Secrets recoverable from CI logs"}
:::impact
Credentials are recoverable by anyone with read access.
:::
:::evidence
- `deploy.yml` echoes the token
:::
:::recommendation
Mask the variable and rotate the token.
:::
:::

:::finding{severity="medium" id="F-02" title="No dependency pinning"}
:::evidence
Floating version ranges in the manifest.
:::
:::

Remediation for :ref[F_01]{kind=finding} is tracked separately.

::appendix

# Methodology

Interviews and a review of the deployment pipeline.

# Charts

One chart of every type, so CI compiles each of them in the image.

:::chart{type=bar stacked caption="E2E bar chart" id=e2e-bar}
| Area     | High | Low |
|----------|------|-----|
| Network  | 3    | 2   |
| Identity | 1    | 6   |
:::

:::chart{type=line caption="E2E line chart" show-data}
```csv
Month;Open;Closed
Jan;12;9
Feb;;11
Mar;15.5;14
```
:::

:::chart{type=pie donut caption="E2E pie chart"}
| Severity | Count |
|----------|-------|
| High     | 5     |
| Low      | 7     |
:::

:::chart{type=scatter x=Effort y=Value label=Name caption="E2E scatter chart"}
| Name | Effort | Value |
|------|--------|-------|
| A    | 1      | 2     |
| B    | 3      | 1.5   |
:::

:::chart{type=radar caption="E2E radar chart"}
| Area | Current | Target |
|------|---------|--------|
| Gov  | 2       | 4      |
| Ops  | 3       | 4      |
| Net  | 1       | 3      |
:::

:::chart{type=risk-matrix caption="E2E risk matrix"}
| ID     | Risk          | Likelihood | Impact |
|--------|---------------|------------|--------|
| RISK1  | Unpatched VPN | 4          | 5      |
:::

:::chart{type=waterfall caption="E2E waterfall chart"}
| Step     | Hours |
|----------|-------|
| Estimate | 120   |
| Extra    | 35    |
| Actual   | total |
:::

# Code

Highlighted code, so CI compiles fvextra in the image. Run `E2E_INLINE_MARK --all`{.sh} first.

```python {highlight="2"}
import os
E2E_CODE_MARK = 1
```

::code{src="assets/example.py" highlight="2"}
