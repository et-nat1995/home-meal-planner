import { loadEnvConfig } from '@next/env';
import { getMigrations } from 'better-auth/db/migration';
import { createAuth } from '../src/server/auth';
import { getPool } from '../src/server/db';
import { createHouseholdSchema } from '../src/server/household';

async function main() {
  loadEnvConfig(process.cwd());
  const pool = getPool();
  try {
    const migrations = await getMigrations(createAuth(pool).options);
    await migrations.runMigrations();
    await createHouseholdSchema(pool);
    console.log('Authentication and household tables are ready.');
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
