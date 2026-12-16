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

# Legenden

:::chart{type=bar legend=right xlabel="Bereich" caption="Legende rechts"}
| Bereich  | Hoch | Niedrig |
|----------|------|---------|
| Netz     | 3    | 2       |
| Identität | 1   | 6       |
:::

:::chart{type=line xlabel="Monat" caption="Legende unten mit Achsentitel, Punkt-Daten" numberformat=point}
| Monat | Offen | Geschlossen |
|-------|-------|-------------|
| Jan   | 1.5   | 2           |
| Feb   | 2.5   | 3.25        |
:::

:::chart{type=scatter label=Name caption="Beschriftung in der ersten Spalte"}
| Name | Aufwand | Nutzen |
|------|---------|--------|
| A    | 1       | 2      |
| B    | 3       | 1,5    |
:::
