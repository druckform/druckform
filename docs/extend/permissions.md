---
title: Permissions
description: What the code of your component may do, and how to ask for more.
---

Components in TypeScript and JavaScript run with few rights. If your component has to read other files, use the network or start a program, the project or the kit asks for that, and each person who renders a document approves it.

This page is for authors. [What asks for your approval](../kits/use.md#what-asks-for-your-approval) explains the question to everyone who uses your component, and what the limits don't protect from.

## What works without permission

| Your code is in | It can read |
|---|---|
| a project | the folders `components` and `templates` |
| a kit | the folder of the kit |

Everywhere else, in the project or the kit, you can import code, JSON and `.txt` files. druckform puts them into the component before it runs:

```ts
import prices from "../data/prices.json";
```

This needs no permission. `ctx.asset` and the values from the start of the document don't need one either. Components in YAML contain no code and need no permissions.

## Ask for more

This component reads prices while the document renders, `components/price.ts`:

```ts
import fs from "node:fs";
import { type Component, Tex, z } from "@druckform/core";

export const schema = z.object({ of: z.string() });

export const meta = {
  name: "price",
  description: "The current price of a drink, from data/prices.json.",
  acceptsChildren: false,
  form: "inline" as const,
  example: ":price{of=espresso}",
};

export const render: Component<typeof schema> = (params) => {
  const prices = JSON.parse(fs.readFileSync("data/prices.json", "utf8"));
  return Tex`${prices[params.of]}`;
};
```

Without permission, `druck render` stops and names what is missing:

```
✗ Access to this API has been restricted. Use --allow-fs-read to manage permissions. The component needs the permission 'readProject'. Declare it under permissions in /home/ada/cafe/druckform.yaml.
```

Declare it in `druckform.yaml`:

```yaml
permissions:
  readProject: true
```

In a kit, `package.json` declares the same keys:

```json
{
  "druckform": { "versions": ["0.8"], "permissions": { "readProject": true } }
}
```

The next `druck render` asks for approval in the terminal. You approve the permissions of your own project too.

## The permissions

| Key | Allows |
|---|---|
| `network: true` | connections to every address |
| `readProject: true` | reading all files in the folder of the project |
| `writeProject: true` | writing files in the folder of the project |
| `programs: true` | starting programs, and the variable `PATH` to find them. They can do everything that the user can do. |
| `env: [MENU_KEY]` | reading these environment variables, and no others |

Relative paths such as `data/prices.json` start at the folder of the project, also for code in a kit. Without a project, it is the folder of the document.

Ask only for what you need. A list that grows asks every user again.

## What fails, and how

| Without | The code sees |
|---|---|
| `readProject`, `writeProject`, `programs` | an error that names the permission |
| `network` | a failed connection with the code `ERR_ACCESS_DENIED` |
| `env` | `undefined` as the value of the variable |

On Node 22 and 24, the code of a project can use the network without permission. Declare it all the same, because Node 26 and the Docker image block it.

Threads (`Worker`), native add-ons and WASI never work. A call that takes longer than 30 seconds, or more than 512 MB of memory, ends the render.

## Work without a permission

`druck lint`, `druck doctor` and `druck components` run without the permissions you declare. Code outside of `render` runs there too, so it must not fail without them.

`render` can't wait for a network request. Make the request at the top of the file, outside of `render`, and catch its error:

```ts
const rate = await fetch("https://example.com/rate.txt")
  .then((answer) => answer.text())
  .catch(() => "no rate");
```

Inside `render`, `ctx.permissions` says what the code may do in this run. A component can then print a placeholder in a project that doesn't ask for the permission:

```ts
if (!ctx.permissions.readProject) return "(no price)";
```

`druck doctor` prints a note as long as the permissions aren't approved on your computer. The note doesn't count as a failure:

```
[warning] project: The project's permissions are not approved yet, so its components ran without permissions. Run `druck approve` in a terminal in /home/ada/cafe.
```

## In CI

No one can answer a question there. Kits and components that ask for nothing work without further steps, so prefer an import over `readProject` where you can.

For the code of a project without kits, you can give the approval in a file if you run the [Docker image yourself](../reference/docker.md#run-the-image-yourself). druckform reads `approvals.yaml` in the folder that `DRUCKFORM_HOME` names. Put the file there and list what you allow. The path is that of the project inside the container:

```yaml
projects:
  /work:
    readProject: true
```

```bash
docker run --rm -v "$PWD:/work" \
  -v "$HOME/ci-approvals:/approvals:ro" -e DRUCKFORM_HOME=/approvals \
  ghcr.io/druckform/druckform:0.8.0 render offer.md
```

The file has to allow everything that `permissions` in `druckform.yaml` asks for. Otherwise the render stops.

This file takes the place of your answer, for every change that anyone makes to the code later. Allow only what you would allow in the terminal, and keep the file outside the project, so that a change to the project can't change it too.

This page doesn't cover kits that need approval in CI. The [consulting kit](../kits/consulting.md) needs none.
