---
lang: de
title: Charts
---

# Balken

:::chart{type=bar caption="Befunde nach Schwere" id=sev values show-data unit="%"}
| Bereich  | Hoch | Mittel | Niedrig |
|----------|------|--------|---------|
| **Netz** | 3    | 5,5    | 2       |
| Identität & Zugriff | 1 | 4 | 6 |
:::

:::chart{type=bar stacked horizontal legend=right xlabel="Anzahl"}
| Bereich | Hoch | Niedrig |
|---------|------|---------|
| Netz    | 3    | 2       |
| Cloud   |      | 4       |
:::

# Linien

:::chart{type=line x=Monat caption="Offene Tickets" ymin=0}
```csv
Monat;Offen;Geschlossen
Jan;12;9
Feb;;11
Mär;15,5;14
```
:::

:::chart{type=line markers=false title="Jahre"}
| Jahr | Wert |
|------|------|
| 2023 | 1    |
| 2024 | 2,5  |
| 2025 | 2    |
:::

# Streuung

:::chart{type=scatter x=Aufwand y=Nutzen label=Name xlabel="Aufwand" ylabel="Nutzen"}
| Name | Aufwand | Nutzen |
|------|---------|--------|
| A, [b] | 1     | 2      |
| C    | 3       | 1,5    |
:::
