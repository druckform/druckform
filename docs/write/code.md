---
title: Code
description: Print source code with colours, line numbers and marked lines, from the document or from a file.
---

You can print source code in colour, mark the lines that matter and include code straight from a file.

````markdown
# Read the menu

```python {highlight="4-5"}
import json

with open("menu.json") as file:
    for item in json.load(file):
        print(item["name"], item["price"])
```

Lines 4 and 5 print each item with its price.
````

The word after the three backticks is the language. Names and short forms such as `python` and `py`, `javascript` and `js`, or `yaml` and `yml` work. Without a language, or with `text`, the code prints in black. Long lines wrap, and a long block continues on the next page.

## Line numbers and marked lines

Write the options in braces after the language:

| Option | Effect |
|---|---|
| `highlight="3,5-7"` | Marks these lines and turns on line numbers |
| `numbers` | Turns on line numbers |
| `numbers=false` | Turns them off for a block with marked lines |
| `start=10` | Starts counting at 10. `highlight` counts from there too. |

````markdown
```yaml {start=10 highlight=11}
opening:
  saturday: "9:00"
  sunday: closed
```
````

## Code from a file

`::code` prints a file, or a part of it. When the file changes, the next render shows the new version.

```markdown
::code{src="scripts/prices.py" lines="3-5" highlight=4}
```

| Option | Effect |
|---|---|
| `src` | Path of the file, from the folder of the Markdown file. Required. |
| `lines` | Prints only these lines: `10-40`, `10-` to the end, or `-20` from the start |
| `highlight` | Marks lines |
| `numbers` | Turns line numbers on, or off with `numbers=false`. They are on with `lines` and `highlight`. |
| `lang` | The language, if the file name doesn't show it |

The line numbers are those of the file. In the example, the printed lines are numbered 3 to 5, and line 4 is marked.

## Code in a sentence

Add the language directly after the code to colour it:

```markdown
Set `open: true`{.yaml} in the file.
```

Without the braces the code prints in black. In headings, captions and table headers it always does.

## Messages from lint

A line that doesn't exist is an error, for example `highlight: line 9 is outside the code (lines 1-5)`. So is a file that druckform can't read. An unknown language is a warning, and the code prints without colours.
