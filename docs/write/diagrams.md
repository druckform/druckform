---
title: Diagrams
description: Draw flowcharts, sequence diagrams and more with Mermaid or PlantUML code in the document.
---

You describe a diagram as text in a Mermaid or PlantUML code block, and druckform draws it in the PDF.

````markdown
# How an order works

:::figure{caption="From order to table" id=order}
```mermaid
flowchart LR
  order[Guest orders] --> pay{Pays at the till?}
  pay -->|yes| make[Barista makes the coffee]
  pay -->|no| tab[Add to the bill]
  tab --> make
  make --> serve[Serve]
```
:::

Figure :ref[order] shows both ways to pay.
````

The [Mermaid documentation](https://mermaid.js.org/) describes all kinds of diagrams and their syntax. `:::figure` adds the caption and the number. Without it, the diagram prints where you write it.

## PlantUML

Use a `plantuml` block for PlantUML code:

````markdown
# Ordering beans

```plantuml maxheight=0.3
@startuml
Café -> Supplier : Order 10 kg
Supplier --> Café : Confirm the date
Supplier -> Café : Deliver
@enduml
```
````

The [PlantUML website](https://plantuml.com/) explains the syntax. PlantUML diagrams usually print as wide as the text, so the example limits the height.

## Size

A diagram is never wider than the text or higher than 82 % of the text area. To make one smaller, add its greatest height to the first line, as `maxheight`. `0.3` is 30 % of the text area:

````markdown
```mermaid maxheight=0.3
flowchart TD
  order[Order] --> make[Make]
  make --> serve[Serve]
```
````

A wide diagram shrinks until it fits, and so does its text. If the labels become too small, draw it from top to bottom (`flowchart TD`) or put it on a [landscape page](components.md#landscape-pages).

## Labels

Labels in Mermaid diagrams are plain text. Use `<br>` for a line break. Other HTML and bold text print as typed.

## Colours

The colours of Mermaid diagrams come from the [style](../design/styles.md#colours-of-diagrams), a file with the colours and fonts of your documents. To colour a PlantUML diagram, write `skinparam` lines after `@startuml`:

````markdown
```plantuml maxheight=0.3
@startuml
skinparam participantBackgroundColor #FFF4D6
Guest -> Barista : One espresso
Barista --> Guest : Here you are
@enduml
```
````

## When a diagram fails

`druck lint` doesn't check the code of diagrams. A mistake in it stops `druck render` with the message of Mermaid or PlantUML.
