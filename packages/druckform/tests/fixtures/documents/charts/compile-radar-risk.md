---
lang: de
---

# Reifegrad

:::chart{type=radar caption="Reifegrad je Bereich" max=5}
| Bereich    | Ist | Ziel |
|------------|-----|------|
| Governance | 2   | 4    |
| Betrieb    | 3   | 4    |
| Netz       | 1,5 | 3    |
| Identität  | 2   | 5    |
| Daten      | 4   | 4    |
:::

# Risiken

:::chart{type=risk-matrix caption="Risikoübersicht" id=risks}
| ID | Risiko                  | Eintrittswahrscheinlichkeit | Auswirkung |
|----|-------------------------|-----------------------------|------------|
| R1 | Ungepatchtes VPN        | 4                           | 5          |
| R2 | Geteilte Admin-Konten   | 3                           | 4          |
| R3 | Veraltetes TLS          | 4                           | 5          |
| R4 | Fehlende Backups        | 2                           | 5          |
| R5 | Schwache Passwörter     | 5                           | 3          |
:::

:::chart{type=risk-matrix x-axis=likelihood levels=3 impact-labels="gering,mittel,hoch" likelihood-labels="selten,möglich,häufig"}
| Risiko | Wahrscheinlichkeit | Auswirkung |
|--------|--------------------|------------|
| Ausfall | 2 | 3 |
| Leck   | 1 | 2 |
:::
