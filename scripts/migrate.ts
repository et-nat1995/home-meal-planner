import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadEnvConfig } from '@next/env';
import { getMigrations } from 'better-auth/db/migration';
import type { PoolClient } from 'pg';
import { createAuth } from '../src/server/auth';
import { getPool } from '../src/server/db';
import { createHouseholdSchema } from '../src/server/household';

// Stable signed bigint assigned to the meal planner migration command.
const migrationLock = '3576956911842504582';

async function discoverAppMigrations() {
  const directory = resolve(process.cwd(), 'db', 'migrations');
  const names = (await readdir(directory))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const versions = new Set<string>();
  for (const name of names) {
    const version = /^(\d{3})_[a-z0-9_]+\.sql$/.exec(name)?.[1];
    if (!version || versions.has(version)) {
      throw new Error(`Invalid or duplicate migration version: ${name}`);
    }
    versions.add(version);
  }
  if (names.length === 0) throw new Error('No planner SQL migrations found.');
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(resolve(directory, name), 'utf8');
      return {
        name,
        sql,
        checksum: createHash('sha256').update(sql).digest('hex'),
      };
    }),
  );
}

async function runAppMigrations(client: PoolClient) {
  const migrations = await discoverAppMigrations();
  await client.query('BEGIN');
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS planner_schema_migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const { rows: applied } = await client.query<{
      name: string;
      checksum: string;
    }>(
      'SELECT name, checksum FROM planner_schema_migrations ORDER BY name COLLATE "C"',
    );
    for (const [index, entry] of applied.entries()) {
      const file = migrations[index];
      if (!file || file.name !== entry.name) {
        throw new Error(
          `Applied migration is missing or out of order: ${entry.name}`,
        );
      }
      if (file.checksum !== entry.checksum) {
        throw new Error(`Applied migration changed: ${entry.name}`);
      }
    }
    for (const { name, sql, checksum } of migrations.slice(applied.length)) {
      await client.query(sql);
      await client.query(
        'INSERT INTO planner_schema_migrations (name, checksum) VALUES ($1, $2)',
        [name, checksum],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  loadEnvConfig(process.cwd());
  const pool = getPool();
  try {
    const client = await pool.connect();
    try {
      // Hold one session lock across both the provider and app migration phases.
      await client.query('SELECT pg_advisory_lock($1::bigint)', [
        migrationLock,
      ]);
      const migrations = await getMigrations(createAuth(pool).options);
      await migrations.runMigrations();
      await createHouseholdSchema(pool);
      await runAppMigrations(client);
      console.log(
        'Authentication, household, and meal planning tables are ready.',
      );
    } finally {
      // Close this connection to release the session lock even on failure.
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    'Migration failed:',
    error instanceof Error ? error.message : 'unknown error',
  );
  process.exitCode = 1;
});
