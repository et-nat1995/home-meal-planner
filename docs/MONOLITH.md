# Meal planner monolith: first slice

**Status:** implementation and decisions based on [the PRD](PRD.md) and [accepted ADRs](adr/README.md). Choices marked **proposed** are not changes to the ADRs.

## One repo, one web process, one database

Use Next.js App Router, React, TypeScript, and PostgreSQL as already agreed. Serve pages and the same-origin `/api/v1` API from one Next.js process. PostgreSQL is a separate runtime dependency, not a second web service: the schema and migrations live in this repo. No monorepo runner, service-to-service HTTP, or browser-to-database access is needed.

| Path | Job |
| --- | --- |
| `src/app/` | Public preview and private household routes; page loads may call server services directly. |
| `src/app/api/v1/` | Thin route handlers: session, validation, status codes, and response serialization. |
| `src/server/` | Household-scoped commands and queries: recipes, week planning, and shopping. Owns transactions. |
| `src/contracts/` | Framework-independent wire conventions used by both server and UI. |
| `db/migrations/` | Forward PostgreSQL migrations, applied once in order with an explicit migration runner. |
| `db/tests/` | SQL schema smoke tests. Use a disposable development database. |

A browser mutation calls its same-origin route, the route resolves the session and membership, and the command validates the revision and commits all affected records together. Client code never imports database or auth modules. No private cache or UI fixture should be the source of truth.

## Data model and integrity

- **Identity:** Users are stable household-domain records. A membership grants access. Provider identities and sessions are separate so a future Google link does not change ownership. The existing Better Auth and two-seat provisioning remain in place. Recovery, operator revocation, and local HTTPS still gate LAN access.
- **Recipes:** One stable recipe plus immutable, ordered revisions with ingredients and steps. Keep a logical ingredient line ID across edits, not across a remove-and-readd. Keep original text; unknown identity, quantity, and unit are representable. Archive, don't delete references.
- **Plan:** One week per household and local Monday; render all seven days and initially allow editing Monday–Thursday dinners. An entry is a pinned recipe revision or free text, never both. Finalization is explicit, not a lock.
- **Shopping:** A finalized plan can have one list. Calculated inputs are linked to their slot and ingredient; opaque item IDs and contribution membership determine continuity. Manual rows and user decisions are distinct from calculated amounts. Review records snapshot prior values and decisions as context, not as active overrides. Keep exact rational quantities and serialize them as strings at the API boundary.

## Behavior decisions to validate with the household

1. **Cutoff proposal:** Store the household's time zone and an absolute cutoff when creating a week. A time-zone change applies to newly created weeks only; don't move existing boundaries. Derive the historical state on reads and reject writes at or after the cutoff, even if no job ran. Sample the database clock after acquiring the serialization lock. A pre-cutoff recipe edit updates pinned recipe revisions for all editable references; one after cutoff never rewrites historical slots.
2. **Shopping scope proposal:** Show only the selected week's shopping list; don't add a shopping-history screen. Drafts show a labeled empty-state preview, and a finalized editable week gets a persisted list. Store lists one per editable finalized week, including future weeks, so switching the selected week doesn't erase work. Historical meal plans remain readable; historical shopping snapshots and retention/disposal policy are separate decisions.
3. **Archive proposal:** Archived recipes are excluded from pickers and new assignments; existing plan entries remain readable and can still be removed or replaced. Archiving by itself doesn't change list math.
4. **Concurrency proposal:** Serialize mutations on the household row for this two-person PoC. Validate aggregate ETags under that lock. Bump the affected recipe/plan/list versions in the same transaction, including when a visible recipe changes without a slot assignment change. Never silently retry or overwrite a stale edit.

## Build order and gate

1. Apply the schema to a disposable PostgreSQL database. Verify constraints and migrations; settle local auth and Pi access in [issue #1](https://github.com/et-nat1995/home-meal-planner/issues/1). Do not expose an unauthenticated fixture app on the network.
2. Confirm the first-slice defaults in [issue #2](https://github.com/et-nat1995/home-meal-planner/issues/2). Build server recipe CRUD and household integration tests.
3. Implement week commands and finalize in one transaction with shopping generation; then implement reconciliation and review against ADR-0004. Run exact-cutoff, stale-edit, rollback, merge/split, and removed-item tests.
4. Integrate the committed PoC shell through the documented seam, starting with one recipe and one dinner, then finalize and verify the shopping list after reload.
5. Add offline calendar labels and due-draft generation as separate increments. AI-assisted intake and production deployment retain their own gates.

The database constraints guard structural invariants. Revision immutability, server authorization, cutoff enforcement, compatible unit arithmetic and reconciliation are enforced and tested in the service layer. See [delivery status and remaining gates](DELIVERY.md).
