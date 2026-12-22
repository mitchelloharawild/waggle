# API and webhooks

There are no accounts, so everything here belongs to **one group** and is
guarded by a secret. Make them on the group's **Integrations** page. If the
group has a PIN, making or showing one needs it.

| | Direction | Secret |
|---|---|---|
| [REST API](#rest-api) | in | API token (`bk_…`), as a Bearer header |
| [Webhooks](#outbound-webhooks) | out | Signing secret (`whsec_…`), to check that a request is genuine |

Below, `https://bees.example` is your `BASE_URL`, `$GID` is the group id and
`$TOKEN` an API token.

## REST API

Base address: `https://bees.example/api/v1/groups/{gid}`

```sh
curl https://bees.example/api/v1/groups/$GID/members \
  -H "Authorization: Bearer $TOKEN"
```

A token is shown once; only its hash is stored. It works for its own group.
Errors are `{ "error": { "code", "message" } }`. 401 means no token or a wrong
one, 403 a token for another group, 404 an unknown id, 429 too many requests.

### `GET /members`

`{ "members": [{ "id", "name", "colour", "archived" }] }`, oldest first.
`?archived=true` includes archived members.

### `GET /export`

The whole group as one JSON file, so a scheduled call makes a backup. Import it
on any server from **Create a group**. That always makes a new group with a new
address. The PIN, API tokens, webhooks, notification sign-ups and activity log
are left out. A tag keeps its code when it is free on the new server;
otherwise it gets a new one and its label must be printed again.

## Outbound webhooks

%APP% POSTs a JSON event to your URL when one of these happens:

| Event | When |
|---|---|
| `inspection.created` | An inspection arrives. It may have been recorded offline some days earlier |
| `hive.changed` | A box is added, a colony is split or requeened, and so on |
| `visit.recommended` | The evening before a day worth visiting a site |

Each webhook subscribes to a subset of these events. The Integrations page also
has a **Send test** button, which sends a `ping` event straight away and
reports the HTTP status it got back. On an instance with
`WEBHOOK_ALLOW_PRIVATE_NETWORKS=false` it only reports "delivered" or
"failed", so it can't be used to probe hosts and ports.

### Request

```
POST /your/endpoint
Content-Type: application/json
User-Agent: Beekeep-Webhooks/1
X-Beekeep-Event: inspection.created
X-Beekeep-Delivery: cm…            (unique per delivery; the same value on retries)
X-Beekeep-Timestamp: 1772357400    (Unix seconds when this attempt was signed)
X-Signature: sha256=5d41402abc4b2a76b9719d911017c592…
```

The body is an envelope:

```json
{
  "id": "evt_3kTq…",
  "type": "inspection.created",
  "createdAt": "2026-03-01T09:30:00.123Z",
  "group": { "name": "Demo bees", "timezone": "Australia/Melbourne" },
  "data": { }
}
```

The envelope never includes the group id, because the group id is the group's
access secret. Use the event `id` to deduplicate (retries resend the same
`id`). The `data` field depends on the event type:

```jsonc
// ping (test button)
{ "message": "Test delivery", "webhook": { "id", "name" } }
```

### Verifying signatures

`X-Signature` is an HMAC-SHA256 of the string `"{X-Beekeep-Timestamp}.{raw body}"`,
keyed with the webhook's signing secret (`whsec_…`) and hex-encoded. To verify a
request:

1. Compute the HMAC over the **raw** request bytes, not over re-serialised JSON.
2. Compare it with the header in constant time.
3. Reject timestamps more than about 5 minutes from your clock.

The timestamp is part of the signed string, so a replayed request can't be
given a fresh timestamp. Step 3 limits how long a captured request stays usable.

The signing secret is shown once when you create the webhook. You can view it
again on the Integrations page (PIN-protected), or rotate it.

**Node.js** (Express shown, but any framework works if it gives you the raw body):

```js
import crypto from "node:crypto";
import express from "express";

const SECRET = process.env.BEEKEEP_WEBHOOK_SECRET; // whsec_…
const app = express();

app.post("/beekeep", express.raw({ type: "application/json" }), (req, res) => {
  const ts = req.get("X-Beekeep-Timestamp");
  const sig = req.get("X-Signature") ?? "";
  const expected =
    "sha256=" + crypto.createHmac("sha256", SECRET).update(`${ts}.${req.body}`).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(ts)) < 300;
  const valid =
    sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  if (!fresh || !valid) return res.sendStatus(401);

  const event = JSON.parse(req.body);
  console.log(event.type, event.data);
  res.sendStatus(204);
});
app.listen(3001);
```

**Python** (Flask):

```python
import hashlib, hmac, os, time
from flask import Flask, request, abort

SECRET = os.environ["BEEKEEP_WEBHOOK_SECRET"].encode()
app = Flask(__name__)

@app.post("/beekeep")
def beekeep():
    ts = request.headers.get("X-Beekeep-Timestamp", "")
    sig = request.headers.get("X-Signature", "")
    body = request.get_data()  # raw bytes
    expected = "sha256=" + hmac.new(SECRET, ts.encode() + b"." + body, hashlib.sha256).hexdigest()
    if not ts.isdigit() or abs(time.time() - int(ts)) > 300 or not hmac.compare_digest(sig, expected):
        abort(401)
    event = request.get_json()
    print(event["type"], event["data"])
    return "", 204
```

### Delivery, retries and auto-disable

- Any **2xx** response counts as delivered. %APP% doesn't follow redirects, so
  a 3xx counts as a failure, as do timeouts (10 seconds) and connection errors.
- Delivery is attempted straight after the event. Failed attempts are retried
  after **1 min, 5 min, 30 min, 2 h and 12 h**: 6 attempts in total, after
  which that delivery is marked failed. The cron job (every 5 minutes) sends the
  retries, so they can arrive up to about 5 minutes later than scheduled.
- Each failed attempt increases the webhook's failure count, and any success
  resets it. After **15 consecutive failed attempts** the webhook is
  **disabled**, and its pending deliveries are dropped. Re-enable it on the
  Integrations page once your receiver is fixed, which also resets the count.
  You can also disable a webhook by hand.
- The Integrations page shows each webhook's last 5 deliveries and its last
  error. Finished deliveries are pruned after 30 days.
- Delivery is at-least-once. Deduplicate on the event `id` or on
  `X-Beekeep-Delivery`.

### Allowed URLs (SSRF)

Webhook URLs must be `http://` or `https://`, with no username or password in
them. Whether they may point at private and LAN addresses depends on
`WEBHOOK_ALLOW_PRIVATE_NETWORKS`:

- **Self-hosted (Docker, `next start`): allowed by default**, so a homelab
  instance can call Home Assistant at `http://192.168.1.20:8123`. This means
  anyone who can open a group on your instance can make it send POST
  requests into your network. That's fine for one group; if you expose a
  self-hosted instance to people you don't trust, set
  `WEBHOOK_ALLOW_PRIVATE_NETWORKS=false`.
- **Vercel: refused by default** (`VERCEL` is set). Setting the variable
  explicitly overrides the default either way.

When private addresses are refused, every address the host resolves to is
checked inside the connection's own DNS lookup, and the request goes to the
address that was checked, so DNS rebinding between "check" and "connect"
doesn't work. Refused: loopback, RFC 1918, link-local (including cloud
metadata addresses), CGNAT, documentation and benchmarking ranges,
multicast and reserved space, IPv6 unique-local, link-local, site-local and
multicast, and IPv4 addresses wrapped in IPv6 (IPv4-mapped such as
`[::ffff:7f00:1]`, NAT64 `64:ff9b::/96`, 6to4 `2002::/16`; Teredo
`2001::/32` is refused outright). `localhost` names are refused too.
Redirects are never followed.

## Cron

`GET` or `POST /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` runs the
timed jobs: reminders, webhook retries, and removing groups deleted more than
30 days ago. Without `CRON_SECRET` it answers 503. The Docker image runs them
itself every 5 minutes. On Vercel, `vercel.json` schedules them.
