# Toybox

Guardians catalog what a child already has; relatives plan gifts without buying duplicates.
Next.js 16 (App Router, `cacheComponents`), Prisma 7 on Postgres, Better Auth, Vitest.

## Prerequisites

- Node.js 22.12+ (or 24+) and npm

## Setup

1. Install dependencies:

   ```sh
   npm install
   ```

   If Prisma later complains that its engines are missing, approve its install scripts and reinstall:
   `npm install-scripts approve prisma @prisma/engines`.

2. Copy `.env.example` to `.env` and fill in the values:

   - `BETTER_AUTH_SECRET`: generate one with
     `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
   - `BETTER_AUTH_URL`: `http://localhost:3000` for local dev
   - `DATABASE_URL` / `TEST_DATABASE_URL`: see the next step

3. Start the two local Postgres databases (one for dev, one for tests) and copy their URLs:

   ```sh
   npx prisma dev -d
   npx prisma dev -n toybox-test -d
   npx prisma dev ls
   ```

   Use each instance's **TCP** URL (`postgres://…`): `default` → `DATABASE_URL`, `toybox-test` →
   `TEST_DATABASE_URL`. They must differ — the tests empty every table, and refuse to run if the two
   are the same.

4. Create the schema and the demo data:

   ```sh
   npx prisma migrate dev
   npm run db:seed
   ```

   The seed creates a "Demo Family" (children Maya and Leo) and three verified accounts, all with the
   password `toybox-dev-123`:

   | Email                 | Role in Demo Family        |
   | --------------------- | -------------------------- |
   | `parent@toybox.test`  | Guardian                   |
   | `grandma@toybox.test` | Inviter                    |
   | `friend@toybox.test`  | Member (can only see Maya) |

5. Run the app at http://localhost:3000:

   ```sh
   npm run dev
   ```

## Email in development

With `RESEND_API_KEY` empty, emails are printed to the dev server console (look for `[email] to=…`);
open the link from there. Photos are stored under `.data/` when `BLOB_READ_WRITE_TOKEN` is empty.

## Deploying

See [docs/deploy.md](docs/deploy.md). In production these must all be set, or the app refuses to
start with `Missing required setting: NAME`: `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`,
`RESEND_API_KEY`, `EMAIL_FROM`, `BLOB_READ_WRITE_TOKEN` (plus `DATABASE_URL`).

## Checks

```sh
npm test          # Vitest; migrates the test database first
npm run lint
npx tsc --noEmit
npm run build
```

## Troubleshooting

- `prisma dev` reports "Lock file is already being held": wait a few seconds and run it again.
- `prisma migrate dev` fails with `type "Role" already exists` on the shadow database: `prisma dev`
  databases are named `template1`, so once it has the schema, Prisma's temporary shadow copy does
  too. To apply migrations you pulled, use `npx prisma migrate deploy` instead. To create a new
  migration, temporarily set `datasource.shadowDatabaseUrl` in `prisma.config.ts` to the instance's
  shadow database (`shadowDatabaseUrl` inside the base64 `api_key` of its `prisma+postgres://` URL).
