# PostgreSQL schema

The application uses the existing Better Auth and household tables as its access boundary. The planner migrations add recipes and exact ingredient lines, weekly plans, lists, reconciliation records, scheduled draft jobs, and household calendar settings.

Run the explicit migration command after backing up the target database:

```sh
npm run db:migrate
```

The runner serializes runs, verifies the checksums of already-applied files, and applies pending SQL and history records together. Add a uniquely numbered forward migration instead of editing an applied file. Migrations do not execute from HTTP handlers or on Next.js startup.

`npm run test:integration` starts disposable PostgreSQL and tests both the schema and application. Directly running SQL in `db/tests` is only for a migrated test database, not household data.

Foreign keys enforce structural integrity and household scoping. Server commands still perform authorization, validate revisions and cutoff, and execute recalculation transactionally.
