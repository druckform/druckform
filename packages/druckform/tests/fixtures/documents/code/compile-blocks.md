# Code

Run `kubectl get pods -A`{.sh} and check `replicas: 3`{.yaml}; plain `a_b{c}%` stays plain.

## Heading with `ls -la`{.sh}

```python
import os

def handler(event: dict) -> str:
    """Return the greeting."""
    name = event.get("name", "world")  # default
    return f"Hello {name}"
```

```yaml
server:
  port: 8443
  tls: true   # required
  hosts: ["a.example", "b.example"]
```

```json
{"enabled": true, "retries": 3, "name": "x{y}"}
```

```bash
export PATH="$HOME/bin:$PATH"
curl -s https://example.org | jq '.items[] | .id' && echo done
```

```dockerfile
FROM python:3.12-slim
RUN pip install --no-cache-dir flask
CMD ["python", "app.py"]
```

```diff
- verify = False
+ verify = True
```

Every printable character, a lone brace in a string, and a trailing backslash:

```python
s = "{"
t = r" !'#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\]^_`abcdefghijklmnopqrstuvwxyz{|}~"
path = "C:\\temp\\"
cont = 1 + \
    2
```

```python {start=10 highlight=12}
ten = 10
eleven = 11
twelve = 12  # this line has the band
thirteen = 13
```

A long marked block across a page break:

```python {highlight="1,35-37,70"}
line_1 = 1  # marked band check
line_2 = 2  # marked band check
line_3 = 3  # marked band check
line_4 = 4  # marked band check
line_5 = 5  # marked band check
line_6 = 6  # marked band check
line_7 = 7  # marked band check
line_8 = 8  # marked band check
line_9 = 9  # marked band check
line_10 = 10  # marked band check
line_11 = 11  # marked band check
line_12 = 12  # marked band check
line_13 = 13  # marked band check
line_14 = 14  # marked band check
line_15 = 15  # marked band check
line_16 = 16  # marked band check
line_17 = 17  # marked band check
line_18 = 18  # marked band check
line_19 = 19  # marked band check
line_20 = 20  # marked band check
line_21 = 21  # marked band check
line_22 = 22  # marked band check
line_23 = 23  # marked band check
line_24 = 24  # marked band check
line_25 = 25  # marked band check
line_26 = 26  # marked band check
line_27 = 27  # marked band check
line_28 = 28  # marked band check
line_29 = 29  # marked band check
line_30 = 30  # marked band check
line_31 = 31  # marked band check
line_32 = 32  # marked band check
line_33 = 33  # marked band check
line_34 = 34  # marked band check
line_35 = 35  # marked band check
line_36 = 36  # marked band check
line_37 = 37  # marked band check
line_38 = 38  # marked band check
line_39 = 39  # marked band check
line_40 = 40  # marked band check
line_41 = 41  # marked band check
line_42 = 42  # marked band check
line_43 = 43  # marked band check
line_44 = 44  # marked band check
line_45 = 45  # marked band check
line_46 = 46  # marked band check
line_47 = 47  # marked band check
line_48 = 48  # marked band check
line_49 = 49  # marked band check
line_50 = 50  # marked band check
line_51 = 51  # marked band check
line_52 = 52  # marked band check
line_53 = 53  # marked band check
line_54 = 54  # marked band check
line_55 = 55  # marked band check
line_56 = 56  # marked band check
line_57 = 57  # marked band check
line_58 = 58  # marked band check
line_59 = 59  # marked band check
line_60 = 60  # marked band check
line_61 = 61  # marked band check
line_62 = 62  # marked band check
line_63 = 63  # marked band check
line_64 = 64  # marked band check
line_65 = 65  # marked band check
line_66 = 66  # marked band check
line_67 = 67  # marked band check
line_68 = 68  # marked band check
line_69 = 69  # marked band check
line_70 = 70  # marked band check
```

:::callout{variant="warn" title="Code in a callout"}
```bash
sudo systemctl restart nginx
```
:::

1. A list item with code:

   ```yaml
   enabled: false
   ```

2. Next item.

A very long line without spaces:

```text
xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

From a file, an excerpt with a marked line:

::code{src="sub/app.py" lines="2-4" highlight="3"}

A config file with an explicit language:

::code{src="nginx.conf" lang=nginx}

An empty file:

::code{src="empty.py"}

Long coloured tokens must wrap, not run off the page:

```python
url = "https://example.org/a/very/long/path/that/keeps/going/and/going/with/more/segments/until/it/is/surely/too/long?x=1"
# a very long comment that also keeps going and going and going well past the right margin of the page
```
