# Family Meal Planner

A private household meal planner in one Next.js and TypeScript application, backed by PostgreSQL. The signed-in workspace uses the same visual shell as the original proof of concept. The public sample preview remains separate and does not read private data.

## Run locally

Use Node.js 24, npm, and PostgreSQL. Keep the development app on loopback for now.

1. Create a PostgreSQL database and a dedicated application user with access to it.
2. Copy `.env.example` to `.env.local`, set `DATABASE_URL`, and set `BETTER_AUTH_SECRET` to a new value from `openssl rand -base64 32`. Keep `.env.local` private. For loopback development use the exact origin configured in `BETTER_AUTH_URL`.

```sh
npm ci
npm run db:migrate
npm run account:create
npm run account:create
npm run dev
```

Open [127.0.0.1:3000/sign-in](http://127.0.0.1:3000/sign-in). The account creation command is interactive and local only. The first call provisions the household; the second fills its second seat. Public signup is disabled. If provisioning is interrupted, inspect for an orphaned auth account before retrying. Account recovery, an operator-friendly revocation workflow, and secure local-network access are not yet deployment-ready.

Do not expose the development server on a network or enter real household data until the HTTPS, recovery, and backup/restore workflow is in place.

## What works

- Save, search, edit, and archive recipes; keep original ingredient text, optional exact amounts, and family ratings.
- Plan Monday–Thursday dinners, navigate by week, fill untouched slots from the recipe library, and keep past recipe content read-only. The seven-day view labels Shabbat and major Jewish holidays without location times. The calendar defaults to diaspora when no household setting is stored.
- Finalize a week to create its shopping list. Add manual items, check off purchases, mark items on hand, edit quantities/categories, and review ingredient changes without losing the old context.
- Run `npm run drafts:run` to check whether a scheduled draft is due. It is an operator command, not a web route. It deduplicates by household and target week; the host must run it periodically for automatic Sunday and catch-up behavior. **No host timer is installed here.**

If you upgrade from an earlier version and already have finalized shopping lists, run `npm run shopping:rebuild` once and refresh the app. It rebuilds editable finalized lists only; historical lists, manual items, and prior review context are preserved.

## Checks

```sh
npm test
npm run test:integration
npm run typecheck
npm run lint
npm run format:check
npm run build
```

The integration suite uses a disposable PostgreSQL cluster and a local Next.js server. It checks two-member access, stale edits, the recipe-to-list workflow, reconciliation, and scheduler concurrency. It does not use your household database.

## Design and rollout

- [Monolith architecture and decisions](docs/MONOLITH.md)
- [HTTP API contract](docs/API.md)
- [PoC UI integration](docs/UI-INTEGRATION.md)
- [PostgreSQL migrations](db/README.md)
- [Incremental delivery and remaining gates](docs/DELIVERY.md)
- [Product requirements](docs/PRD.md) and [accepted architecture decisions](docs/adr/README.md)
