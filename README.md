# Family Meal Planner

A family-first meal planner. The current application is an **interactive sample preview** of the proposed manual planning flow, not a household-ready release. It uses hard-coded example recipes and keeps changes only in the current browser session. Refreshing resets the preview. Do not enter private household information.

## Run the preview

Requires Node.js 20.9 or newer and npm.

```sh
npm install
npm run dev
```

Open http://127.0.0.1:3000. The development server binds to the local machine only. Run `npm test`, `npm run typecheck`, and `npm run build` to verify the current draft.

The sample allows you to choose dinners, open example recipes, finalize a sample plan and check items on a shopping preview. Changing a meal resets the sample list state. Its simple aggregation is limited to exact matching names and units and is not the production shopping-list reconciliation contract.

## Next steps

The approved [first draft plan](docs/FIRST-DRAFT-PLAN.md) and [implementation backlog](docs/BACKLOG.md) describe the work required to turn this preview into the real application. In particular, persistence for recipes and plans, secure local network access, account recovery, recipe editing, historical plans, exact quantity handling, and [ADR-0004](docs/adr/0004-shopping-list-reconciliation.md) reconciliation are not implemented. The preview is not suitable for real household data or network deployment.

See the [product requirements](docs/PRD.md) and [architecture](docs/ARCHITECT.md) for the full scope and open decisions.

## Access foundation (development)

The sample preview remains available without an account and contains no private data. An early household access foundation is available separately at `/sign-in` and `/household`; the household page currently only verifies access. It is not connected to recipes or planning.

To exercise it locally, install and start PostgreSQL separately and create an empty database and a dedicated database user with permissions to create and alter its tables. Copy `.env.example` to `.env.local`, set `DATABASE_URL` to that database, and generate a unique `BETTER_AUTH_SECRET` with `openssl rand -base64 32`. Keep `.env.local` private. For loopback development, leave the example `BETTER_AUTH_URL` unchanged and use that same address in the browser. Then run:

```sh
npm run db:migrate
npm run account:create
npm run account:create
npm run dev
```

Account creation must be run in an interactive terminal on the host. It prompts for each person's details and hides password input; public registration is disabled. The first account creates the household, and a maximum of two seats can be provisioned. Members can sign out from `/household`. The access check reads the current membership from PostgreSQL on every request; revoking a membership invalidates access even when a session still exists.

The migration command applies Better Auth's required tables and the initial household tables. Run it again after dependency or schema updates only after reviewing the changes and backing up any data. If provisioning is interrupted after the authentication account is created but before membership is linked, that account cannot access the household; an operator must inspect and resolve the orphan before retrying. Account recovery and a supported revocation command are not yet implemented.

`npm run test:integration` starts a disposable local PostgreSQL instance, exercises the access rules, and deletes its temporary database after the test. It needs permission to start a local server. On Node 22, the current lint dependencies recommend Node 22.13 or newer.

The local HTTPS, DNS and Raspberry Pi deployment approach is still undecided. Do not expose the development server on the home network or use real household data until secure network access, account recovery, revocation, and the remaining foundation are complete.

## Monolith foundation

- [First-slice architecture and build order](docs/MONOLITH.md)
- [HTTP API contract](docs/API.md)
- [Integrating the existing UI](docs/UI-INTEGRATION.md)
- [PostgreSQL bootstrap migration](db/migrations/001_core.sql)
