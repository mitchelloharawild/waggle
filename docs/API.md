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

### `GET /colonies`

Living colonies by name. `?ended=true` includes ended ones.

```jsonc
{
  "colonies": [
    {
      "id": "V1StGXR8_Z5jdHi6B-myT",
      "name": "Grevillea",
      "type": { "key": "nuc", "name": "Nuc" },
      "site": { "id": "cm…", "name": "Creek site" },   // or null
      "startedAt": "2026-10-02T03:10:00.000Z",
      "endedAt": null,
      "endReason": null,                                // died, absconded, sold, given, stolen, destroyed, other, combined, or swarmed for older ones
      "newKeeperRegistration": null,                    // of who bought it or was given it
      "lastInspectedAt": "2026-11-28T03:10:00.000Z",
      "due": { "date": "2026-12-05", "reason": "followUp", "overdueDays": 17 },
      "recommendedDay": "2026-12-23",                   // null when no day is recommended
      "varroaTest": { "dueDate": "2027-02-26", "overdueDays": 0 },
      "issues": [{ "key": "room", "question": "Room to grow", "value": "crowded", "since": "2026-11-28T03:10:00.000Z" }],
      "queen": { "id": "…", "name": "Grevillea 2026", "year": 2026, "mark": "white", "line": null, "since": "2026-10-23T03:10:00.000Z" }
    }
  ]
}
```

Days are local to the site. `due.reason` is `never` (not inspected yet),
`interval`, `followUp` or `varroa`. `due` is null for an ended colony, and when
every season is set to leave shut. `varroaTest` is null for stingless bees and
ended colonies; its `dueDate` is null when none was ever done, which means the
next visit.

### `GET /colonies/{colonyId}`

`{ "colony": { … } }`: the same fields, and

| Field | Holds |
|---|---|
| `note` | The latest note for next time that is not done yet |
| `parts` | `{ id, code, kind, role, frames, depth, since }`, from the bottom up. `role` is `brood` or `honey`, worked out from the excluder and the order of the boxes |
| `answers` | The latest observed answer to each question: `{ key, question, value, observedAt }` |
| `treatments` | Those still in the hive: `{ id, product, amount, startedAt, removeBy }` |
| `sensors` | `{ metric, label, unit, value, at }` |

### `GET /inspections`

Newest first. `?colony=` limits it to one colony, `?since=` to inspections from
that time on (ISO 8601 with a zone), and `?limit=` sets the page size (1 to 100,
default 20). Pass `nextCursor` as `?cursor=` for the next page.

```jsonc
{
  "inspections": [
    {
      "id": "…",
      "colony": { "id": "…", "name": "Banksia" },
      "inspectedAt": "2026-12-01T03:10:00.000Z",
      "member": { "id": "…", "name": "Alex" },          // or null
      "note": "Bring a beetle trap for the top box",
      "answers": [
        { "key": "honey", "question": "Honey", "value": "medium", "origin": "observed", "observedAt": "2026-12-01T03:10:00.000Z" }
      ]
    }
  ],
  "nextCursor": null
}
```

`question` is the wording at the time. `origin` says how sure the answer is:
`observed` that day, `carried` over from `observedAt`, or `default` when nobody
reported anything. Unanswered questions are left out.

### `POST /inspections`

Records an inspection. Only `colonyId` is required.

```sh
curl https://bees.example/api/v1/groups/$GID/inspections \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{
    "id": "scale-2026-12-22",
    "colonyId": "V1StGXR8_Z5jdHi6B-myT",
    "inspectedAt": "2026-12-22T09:30:00+11:00",
    "member": "Alex",
    "note": "Add a super next time",
    "answers": { "honey": "full", "brood_frames": 5, "varroa": { "test": { "method": "wash", "count": 2, "sampled": 300 } } }
  }'
```

- `id`: 8 to 64 letters, digits, `-` or `_`. Sending the same one again changes
  nothing, so a script can safely try again.
- `inspectedAt`: now when left out, and at most a year back.
- `member`: an id, or a name in any case.
- `answers`: by question key, as `GET /inspections` lists them. A choice takes the
  value of one of its answers. `varroa` takes `seen` (`yes` or `no`), a `test`
  (`wash`, `sugar` or `drone`), or both. They all count as observed.

Answers 201 with `{ "inspection": { … } }`, or 200 when the id was already there.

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

With `?photos=true` the file also holds the group's photos, up to 100 MB.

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
// inspection.created
{
  "colony": { "id", "name" },
  "inspection": {
    "id", "inspectedAt", "nextNote",
    "answers": [{ "questionId", "key", "question", "value", "origin" }]   // value null = not checked
  }
}

// hive.changed
{
  "colony": { "id", "name" },            // null for a part or queen outside any colony
  "event": { "id", "type", "at", "data" }
}

// visit.recommended
{
  "site": { "id", "name" },
  "day": "2026-12-23",                   // local to the site
  "forecast": { "high": 26, "wind": 12, "from": 10, "to": 14 },   // °C and km/h, and the local hours that suit
  "colonies": [{ "id", "name", "due", "reason", "varroaTest" }]
}

// ping (test button)
{ "message": "Test delivery", "webhook": { "id", "name" } }
```

`event.type` is one of:

- colonies: `colony.started`, `colony.updated`, `colony.split`,
  `colony.combined`, `colony.swarmed`, `colony.ended`, `site.moved`
- parts: `box.added`, `box.removed`, `gear.moved`, `hive.arranged`,
  `excluder.set`,
  `asset.registered`, `asset.updated`, `asset.status`, `asset.cleaned`,
  `tag.assigned`
- queens: `queen.changed`, `queen.recorded`, `queen.updated`, `queen.ended`
- work: `treated`, `treatment.removed`, `harvested`, `fed`, `trap.set`

Its `data` is what the phone sent, described in `src/lib/hive/events.ts`. A tag's
token is never included.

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

- **Refused by default.**
- Set it to `true` to call something on your own network, such as Home
  Assistant at `http://192.168.1.20:8123`. Anyone who can open a group on your
  instance can then make it send POST requests into your network, so do this
  only when you trust them all.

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
timed jobs: forecasts, reminders, webhook retries, and removing groups deleted more than
30 days ago. Without `CRON_SECRET` it answers 503. The Docker image runs them
itself every 5 minutes. On Vercel, `vercel.json` schedules them.
