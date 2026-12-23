<img src="public/icons/icon.svg" alt="" width="96" height="96" align="right">

# Beehive inspections

**Report what you found.**

Scan a tag on any part of a hive to open the colony it belongs to, then record
an inspection in a few taps. No accounts, and it works out of reception.

- **Tags on boxes, not on colonies.** A box, base or lid keeps its tag when it
  moves, and scanning it always opens the colony it is in today.
- **Labels.** Print them on an A4 sheet, or straight to a Phomemo label printer
  over Bluetooth.
- **Quick to fill in.** Most answers start from last time, shown as such.
- **Offline.** Everything about your hives is kept on the phone. Inspections
  are sent when there is reception, once each.
- **Hive changes and queens.** Move a colony to new gear, split, combine and
  requeen, and follow each queen's line.
- **Photos.** Add them to an inspection, a pest, a queen or a box, also out of
  reception. Their location is removed.
- **When to inspect.** Intervals by season for each site, with the forecast.
- **Private.** Groups are shared by a secret link. No accounts, no trackers.
- **Yours.** Export a group to a file and import it on any server. There is a
  REST API and signed webhooks.

The app's working name is set in `app.config.json`; `APP_NAME` at build time
overrides it.

## Run your own

You need [Docker](https://docs.docker.com/get-docker/). Copy
[`compose.sqlite.yaml`](compose.sqlite.yaml) to a folder on your server, and in
that folder run:

```sh
echo "BASE_URL=https://bees.example.com" > .env
docker compose -f compose.sqlite.yaml up -d
```

This uses the published image, `ghcr.io/mitchelloharawild/beekeep`.

It listens on port 3000 and sets up its own database. Put it behind HTTPS:
offline use, the camera, notifications and NFC need it. For Postgres use
`compose.prod.yaml`. Every setting is in [Deployment](docs/DEPLOYMENT.md).

## Docs

Also served by the app at `/docs`.

- [Architecture](docs/ARCHITECTURE.md): the data, offline use, and the
  contracts between parts of the code.
- [Development](docs/DEVELOPMENT.md): set-up, layout and conventions.
- [Deployment](docs/DEPLOYMENT.md): Docker, Vercel and every setting.
- [API](docs/API.md): REST and webhooks.

## Licence

[MIT](LICENSE). The bundled font, Atkinson Hyperlegible, has its own licence in
`src/fonts/LICENSE`. Built on [Yakka](https://github.com/mitchelloharawild/yakka)
with the help of [Claude Code](https://claude.com/claude-code).
