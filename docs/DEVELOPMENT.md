# Development

## Set up

Node 20 or later, and Docker for Postgres.

```sh
cp .env.example .env      # then fill in what it asks for
docker compose up -d      # Postgres on port 5433
npm ci                    # also makes both Prisma clients
npm run db:deploy         # create the tables
npm run db:seed           # a demo group; prints its address
npm run dev               # http://localhost:3100
```

For SQLite, set `DATABASE_URL="file:./data/beekeep.db"` first. The service
worker runs only in a production build: `npm run build && npm start`.

## Checks

```sh
npm run typecheck
npm run lint
npm test                  # SQLite
npm run build
npm run test:e2e          # Chrome at 390 px, against the last build
```

`src/test/db.ts` gives a test file its own migrated database. Set
`TEST_POSTGRES_URL` to a server where it may create databases to run the same
tests on Postgres. Set `E2E_PORT` when two copies of the code run at once.
Tests never call the weather service.

## Conventions

- The name of the app is written once, in `app.config.json`. Messages and docs
  use `%APP%`; code uses `APP_NAME`.
- Every text on screen comes from `messages/en/*.json`, one file per area.
- No helper that only calls another function. Comments are one line, saying
  what the code does.
- Hive rules live in `src/lib/hive` and import nothing from the server or the
  browser. Pass `now` in; do not read the clock.
- A schema change needs both migrations, see
  [Deployment](DEPLOYMENT.md#sqlite-how-it-works-and-trade-offs).
- Errors are a `DomainError` with a reason in capitals. Its text is in
  `messages/en/hive.json` under `errors`.

## Next.js 16

Read `node_modules/next/dist/docs/` before using one of its features; much has
changed.

- `cacheComponents` is on. Anything read per request (`params`, `headers()`,
  the database) must sit inside `<Suspense>`, or the build fails.
- `new Date()`, `Math.random()` and `crypto.randomUUID()` during rendering stop
  a page being static. Read them in effects and event handlers.
- `params` and `searchParams` are promises.
- After removing a route run `npx next typegen`, or types report old errors.
- `src/proxy.ts` is what used to be middleware.

## Prisma 7

- Import types from `@/generated/prisma/client` and the client from `@/lib/db`.
- `prisma migrate reset` refuses to run for an AI agent. Add a migration.
- No scalar lists, `@db.*` types or `mode: "insensitive"`: SQLite lacks them.

## Building in parallel

Each worktree needs its own `.env` with its own database and port, and its own
`npm ci`. Run one `next build` at a time.
