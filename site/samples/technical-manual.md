---
title: Larchpost manual
subtitle: Version 2.4, for administrators and developers
confidentiality: Public
glossary: technical-manual-glossary.yaml
lang: en
---

Larchpost delivers events from your application to other services. Your application sends each
:term[event]{key=Event} once, and Larchpost tries up to five times until the
:term[receiver]{key=Receiver} confirms it. This manual covers the installation, the configuration and
the code you need on both sides.

# How it works

Your application sends an event to Larchpost with an HTTP request. Larchpost stores it in its
database, answers at once and then delivers a copy to every receiver of this type of event. Your
application never waits for a slow receiver.

:::figure{caption="One event, two receivers" id=overview}
```mermaid maxheight=0.18
flowchart LR
  app["Your application"] --> lp["Larchpost"]
  lp <--> db[("PostgreSQL")]
  lp --> a["Warehouse"]
  lp --> b["Accounting"]
```
:::

# Installation

Larchpost is a single program for Linux. It needs PostgreSQL 15 or later and 512 MB of memory. Create
an empty database, then run:

```bash
sudo dpkg -i larchpost_2.4.0_amd64.deb
sudo nano /etc/larchpost/config.yaml
sudo larchpost migrate
sudo systemctl enable --now larchpost
```

The second command opens the configuration, which the next section describes, and the third creates
the tables. Check that the service is ready:

```bash
curl http://localhost:8480/health
```

The answer is `{"status":"ok","waiting":0}`. The number shows how many events wait for delivery.

# Configuration

This file sends paid orders to two receivers. The marked lines are different for every receiver.

```yaml {highlight="8-10,12-14"}
listen: 127.0.0.1:8480
database: postgres://larchpost@localhost/larchpost
api_key: ${LARCHPOST_API_KEY}
timeout: 10s

receivers:
  warehouse:
    url: https://warehouse.example.com/events
    events: [order.paid, order.cancelled]
    secret: ${WAREHOUSE_SECRET}
  accounting:
    url: https://accounting.example.com/hooks/orders
    events: [order.paid]
    secret: ${ACCOUNTING_SECRET}
```

Larchpost reads values such as `${WAREHOUSE_SECRET}` from environment variables, so that no
:term[secret]{key=Secret} is in this file. Set them in `/etc/larchpost/env` and restart the service after
each change.

| Setting | Default | Meaning |
|---|---|---|
| `listen` | `127.0.0.1:8480` | Address and port of the API |
| `database` | none | Connection to PostgreSQL |
| `api_key` | none | Key that your application sends |
| `timeout` | `10s` | How long a receiver may take to answer |
| `receivers.*.url` | none | Where the events go, HTTPS only |
| `receivers.*.events` | all | Types of events to deliver |
| `receivers.*.secret` | none | Key for the signature, at least 32 characters |

{caption="Settings in config.yaml" #settings widths="2.3,1.8,4.1"}

# Send an event

Send a `POST` request with the type of the event, an ID and your data:

```bash
curl http://localhost:8480/v1/events \
  -H "Authorization: Bearer $LARCHPOST_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "id": "order-20871-paid",
    "type": "order.paid",
    "data": { "order": 20871, "amount": "49.90", "currency": "EUR" }
  }'
```

Larchpost answers with status 202 when it has stored the event. If you get no answer, send the same
request again. Larchpost ignores an ID that it already knows.

# Receive an event

A receiver gets the same JSON with two additional headers. `Larchpost-Time` is the time of the
:term[attempt]{key=Attempt} in seconds since 1970. `Larchpost-Signature` is the
:term[signature]{key=Signature}, an HMAC-SHA256 of the time, a dot and the body. Check both before you
trust the content:

```python {highlight="9,13"}
import hashlib
import hmac
import time


def is_genuine(headers, body: bytes, secret: str) -> bool:
    """Return True if the request comes from Larchpost and is recent."""
    sent_at = headers["Larchpost-Time"]
    if abs(time.time() - int(sent_at)) > 300:
        return False
    signed = sent_at.encode() + b"." + body
    expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, headers["Larchpost-Signature"])
```

Line 9 rejects a request that is more than five minutes old, so that nobody can record one and send
it again later. Line 13 takes equally long for every wrong signature, which gives an attacker no
hints.

Answer with a status from 200 to 299 within ten seconds. Do slow work afterwards, or the attempt
counts as failed.

# Failed deliveries

Any other status, or no answer within the timeout, is a failed attempt. Larchpost makes five attempts
and waits longer after each one.

:::figure{caption="A receiver that is down for a short time" id=retry}
```plantuml maxheight=0.29
@startuml
hide footbox
skinparam defaultFontName Liberation Sans
skinparam ParticipantBackgroundColor white
participant "Your application" as app
participant Larchpost as lp
participant Warehouse as wh
app -> lp : POST /v1/events, order.paid
lp --> app : 202 Accepted
lp -> wh : Attempt 1, POST /events
wh --> lp : 503 Service Unavailable
lp -> lp : wait 30 seconds
lp -> wh : Attempt 2, POST /events
wh --> lp : 200 OK
@enduml
```
:::

| Attempt | Wait before it | Time since the event |
|---|---:|---:|
| 1 | 0 s | 0 s |
| 2 | 30 s | 30 s |
| 3 | 5 min | 5 min 30 s |
| 4 | 1 h | 1 h 5 min 30 s |
| 5 | 12 h | 13 h 5 min 30 s |

{caption="Attempts to deliver an event" #attempts widths="1,1.5,2"}

A receiver can get the same event twice, for example when its answer was lost. Compare the `id` with
the events you have already processed.

After the fifth attempt the event becomes a :term[dead letter]{key="Dead letter"}. List these events
and send them again when the receiver works:

```bash
larchpost dead list --receiver warehouse
larchpost dead resend --receiver warehouse --since 2026-11-02
```

## Common problems

| What you see | Cause | What to do |
|---|---|---|
| API answers 401 | The API key is wrong or missing | Compare the key with `LARCHPOST_API_KEY` |
| API answers 422 | `id` or `type` is missing | Read the `error` field in the answer |
| Every signature is wrong | The receiver changes the body before the check | Calculate the signature from the raw bytes |
| `waiting` keeps growing | A receiver is slow or down | Read the log of the receiver |

{widths="2,2.4,2.8"}

# Glossary

::glossary
