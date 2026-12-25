# Architecture

## 1. The idea

A **colony** is the living record. **Assets** (boxes, bases, lids, Flow supers)
are things with a number and usually a tag. A **placement** says an asset was in
a colony from one time to another, in one position. Tags belong to assets, so a
scan finds the asset, then its open placement, then the colony.

Everything about a hive is worked out on the phone from one copy of the group,
the **snapshot**. Changes are applied to that copy at once, wait in a queue, and
are sent when there is reception. The server applies the same rules to the
database.

## 2. Two paths

| | Used for | Works offline |
|---|---|---|
| **Snapshot and queue** (`POST /api/offline/snapshot`, `POST /api/offline/replay`) | Colonies, assets, placements, queens, treatments, inspections | Yes |
| **tRPC** (`/api/trpc`) | Older history, sites, questions, tags, members, settings, integrations | No |

A screen that changes something over tRPC calls `store.sync()` afterwards, so
the snapshot follows. Nothing about a hive is written over tRPC.

## 3. Snapshot

`Snapshot` in `src/lib/hive/types.ts`, built by `buildSnapshot()` in
`src/lib/services/snapshot.ts`. Request `{ groupId }`; the answer has
`version` (`SNAPSHOT_VERSION`), `generatedAt`, the group, members, sites with
their forecast, hive types, sections, questions, recent inspections, sensors,
and `hive`: the rows the rules work on. Raise `SNAPSHOT_VERSION` when its shape
changes: an update is then installed only once the phone has fetched copies it
can read, and a page still open keeps its own until the next screen. Times are
ISO strings.

The group's PIN hash, tokens and webhooks are never in it.

## 4. What a phone sends

`src/lib/hive/submission.ts`. `{ items: Submission[] }`, at most
`MAX_REPLAY_BATCH`, applied in order. Each item names its group and member and
is one of:

- `inspection`: a new inspection with its answers. Each answer has a value and
  an **origin**: `observed`, `carried` (last time's answer, not touched),
  `default` or `unchecked`. `observedAt` is when a carried answer was really
  seen.
- `inspection.update`: a correction. Answers left out stay as they were.
- `event`: something done to a hive, from the list in
  `src/lib/hive/events.ts` (`EVENT_DATA`).

Every item has a `clientId` made once on the phone, which becomes its id in the
database. Sending it twice makes nothing new. Results, one per item:

| Result | Meaning | On the phone |
|---|---|---|
| `created`, `duplicate` | It is stored | Dropped once a newer snapshot is stored |
| `refused` with a `reason` | It never will be | Kept and shown with the reason; `store.retry` or `store.discard` |
| `retry` | Not now | Stays in the queue, and later items of its group wait behind it |

Any other answer (an error, too many requests, the sign-in page of a public
network) leaves the queue as it is. One page or worker sends at a time. A
browser that refuses storage sends directly, and says so when that fails.

Times may be up to a year old, except the start of a colony, which may be any
day from 1900 on. `colony.updated` can correct that start (`startedAt`), but not
past anything already recorded, nor for a colony that came from another. Several items submitted together stay in order,
such as an inspection and the box added during it (`inspectionId`).

## 5. Hive rules

`applyEvent(state, event, known)` in `src/lib/hive/events.ts` is a pure function
returning the new state and the row changes (`ops`). The phone uses the state;
`recordEvent()` in `src/lib/services/hive.ts` writes the ops in a serializable
transaction. Add an event by adding its schema and its case there: both sides
follow.

An asset has at most one open placement, and a colony at most one queen: a
nullable unique column on each table makes the database refuse a second one.
When two phones move the same box, the later change wins and a notice shows.

A note for next time stays open, in `notes` of the snapshot, until a later
inspection of the colony names it in `doneNotes`.

Phones may send a change long after newer ones. The later change wins, whichever
arrives first:

- A change dated before a newer one is filed in the past, so a swarm reported late
  ends the old queen and leaves the new one. `applyEvent` then returns `late`, and
  a phone that sees this while someone fills in a form asks for a later date.
- Colonies, assets and queens note in `changedAt` when each edited field last
  changed. An older edit of the same field is left out.
- When the newer records cannot be true with it, such as a colony that died before
  it got a new box, it is refused with `TOO_EARLY` and stays on the phone.

| File in `src/lib/hive` | Decides |
|---|---|
| `answers.ts` | What an inspection starts with, issues, what a saved answer means |
| `brood.ts` | Which boxes hold brood, from the excluder and their order |
| `events.ts` | What each change does |
| `resolve.ts` | Where a scan leads |
| `schedule.ts` | Season stages, due dates, good days |
| `visits.ts` | The next visit of every colony, from a snapshot. Used by the screens, reminders and the API |
| `lineage.ts` | Mothers, daughters, traits by line |
| `defaults.ts` | Built-in hive types and questions |

## 6. Screens

`src/app/shell/page.tsx` is one static page. The server answers `/groups/**` and
`/t/**` with it (`rewrites` in `next.config.ts`), and the service worker
answers the same addresses from its cache. So a hive never opened on this phone
still opens without reception. `src/components/app/hive-app.tsx` picks the
screen in the browser.

- A route is `{ path, screen }` relative to `/groups/{groupId}`, such as
  `colonies/:colonyId`; the screen gets the parameters as props.
- Link with `AppLink` and move with `navigate()` from
  `src/components/app/navigation.tsx`. `next/link` would ask the server.
- A form calls `useUnsaved(dirty, save)` from `src/components/app/unsaved.tsx`.
  Links and the back button then ask before its changes are lost. A button that
  closes it goes through `leave()`. `navigate()` never asks, so it is for after
  saving. A new inspection needs none of this, as its draft is always stored.
- `useHive()` gives `data` (the snapshot with waiting changes applied), and
  `store.submit(items)`, `store.sync()`.

Each area owns a folder, a router and a message file:

| Area | Folder | Router | Messages |
|---|---|---|---|
| Colony, form, history | `src/areas/inspect` | `inspections.ts` | `inspect.json` |
| Gear, queens, assets | `src/areas/gear` | `gear.ts` | `gear.json` |
| Colony list, sites, timing, settings | `src/areas/manage` | `questions.ts`, `sites.ts` | `manage.json` |
| Scanning, tags, printing | `src/areas/tags` | `tags.ts` | `tags.json` |

| Address after `/groups/{groupId}` | Area | Screen |
|---|---|---|
| (nothing) | manage | All colonies |
| `timing`, `timing/:siteId` | manage | When to inspect, and its settings |
| `sites/new`, `sites/:siteId`, `questions`, `questions/new`, `questions/:questionId`, `types` | manage | Sites, questions and hive types |
| `members`, `settings`, `integrations`, `activity` | manage | The group |
| `settings/group`, `settings/access`, `settings/share`, `settings/notifications`, `settings/data`, `settings/device` | manage | One group of settings each |
| `start` | gear | First run: a site, a colony, its first inspection |
| `colonies/new` | gear | New colony (`?asset=` starts it in a box, `?site=` chooses the site) |
| `colonies/:colonyId` | inspect | Colony (`?scanned=` names the scanned asset) |
| `colonies/:colonyId/inspect` | inspect | The form, with what was done to the hive (`?do=` opens one change from `src/areas/gear/change-list.ts`, `?asset=` starts it with a part) |
| `colonies/:colonyId/history`, `inspections/:inspectionId`, `inspections/:inspectionId/edit` | inspect | History, one inspection, correcting it |
| `colonies/:colonyId/edit` | gear | Correcting the hive: order of the boxes, their numbers, name, type, site and start |
| `assets`, `assets/new`, `assets/:assetId` | gear | Equipment: parts, and the way to tags and hive types (`assets/new?token=` puts a blank tag on the part) |
| `queens`, `queens/new`, `queens/:queenId` | gear | Queens and their lines, reached from their colonies |
| `scan` | tags | Scanner (`?asset=` offers a spare part to an open inspection) |
| `tags`, `tags/print`, `tags/assign/:token` | tags | Tags (`tags/print?asset=` starts with one part, `?tags=` shows labels) |
| `waiting` | tags | Changes waiting or refused, and boxes two phones moved |

Other areas can use `TagScanner` and `WaitingNotice` from `src/areas/tags`.
Shared parts are in `src/components/hive`: `screen.tsx` (frame, cards, buttons,
closed sections), `answer-row.tsx` (answer rows, with the last-time style) and
`hive-drawing.tsx`.

## 7. Access

The group id is 128 random bits and works as the password: whoever has it can
read and change the group. Nothing else identifies people; a phone remembers
which member it is.

A tag has its own token. `tags.resolve` answers with a fingerprint, a hash that
only a phone already holding the group id can match. It never names the colony,
the asset or the group. With **Join by scanning a tag** on, it also gives the
group id, which is full access, so that is off for new groups.

Group pages and tag pages send `Referrer-Policy: no-referrer` and are not
indexed. An optional PIN guards settings.

### Printing labels

The browser prints labels on A4 sheets and rolls (`print-screen.tsx`). A Phomemo
printer gets them directly over Web Serial, by Bluetooth or USB
(`phomemo.tsx`), which only Chrome and Edge have. In `src/lib/labels`,
`layout.ts` places everything in printer dots, for paper too, and leaves out the
date and then the contact details where a size has no room. `draw.ts` draws it on
a canvas, for the preview and the printer alike, and `printer.ts` holds the one
connection. The phone and registration number come from the group's settings. `phomemo-protocol` makes the commands. Each label is its own
transfer, so a run can stop between two. A size is the width of the label
across the roll, then its length along it, whichever way it is read. The M110
takes labels of 50 mm but its head prints 48, so `settings.ts` keeps rows to the head. The printer never says whether a label
came out, only that it stopped taking data. Its settings stay on the phone.

`e2e/printer.ts` is a printer that is not there, which reads the labels back
from the commands. No test needs a real one.

### Photos

A photo belongs to an inspection, one of its answers, a hive event, a queen or
an asset (`PhotoTarget` in `src/lib/photos.ts`). The phone shrinks it, keeps it
in its own `photos` store and sends it with `POST /api/photos`
(`src/lib/client/photos.ts`), only once its record has left the queue and is no
longer a draft. The records never wait for it. `clientId` is also its id, so
sending twice changes nothing. The server draws it again without metadata
(`src/lib/services/photos.ts`).

`GET /api/photos/{id}` wants the group's id in the `X-Group` header, so an
`<img>` cannot use the address: `src/components/hive/photos.tsx` fetches the
bytes. The snapshot lists every photo, with small copies of those in each
colony's latest inspection. Without `photos` in the snapshot, nothing about
photos is drawn. An import creates the records first; the phone then sends the
pictures through the same queue.

## 8. Weather

The server fetches forecasts from Open-Meteo by rounded location and stores
them by that rounded cell, so sites close together share one row
(`src/lib/services/weather.ts`). The cron tick fetches a forecast
when it is over 12 hours old. It is fetched when over 3 hours old after a phone
asks for its snapshot, and before a site's reminder is decided. A failure keeps
the old copy and is tried again after 10 minutes. Phones only ever see the copy
in their snapshot. Without a forecast, due dates still show.

The hours from 2 after sunrise to 1.5 before sunset are kept (`inspectHours`), or the
middle 3 of a short day, not a daily total. `judgeDay` calls a day
good when 3 hours in a row suit, so a shower at one end of the day or an overcast
sky does not rule it out. An hour is wet above the site's chance of rain, or from
0.5 mm. Today counts only the hours still to come.

`sites.suggestStages` turns ten years of daily highs into suggested seasons.

## 9. Reminders

`sendSiteReminders()` runs with every cron tick. From 18:00 at a site it looks at
tomorrow as if it were that day. If colonies are recommended for it, it sends
the webhook event `visit.recommended`, Web Push, and ntfy or Apprise when set. A
`SiteReminder` row per site and day makes sure it is sent once. The same colonies
are not brought up again within 3 days. If no tick ran in the evening, the first
one before 9:00 sends it.

## 10. Databases

One Prisma schema, Postgres or SQLite, with a migration history for each. See
[Deployment](DEPLOYMENT.md#sqlite-how-it-works-and-trade-offs).
