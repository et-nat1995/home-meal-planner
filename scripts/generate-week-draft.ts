import { loadEnvConfig } from '@next/env';
import { getPool } from '../src/server/db';
import { runDueDraft } from '../src/server/scheduled-suggestions';

async function main() {
  loadEnvConfig(process.cwd());
  const pool = getPool();
  try {
    const { rows } = await pool.query<{ id: string }>(
      'SELECT id FROM household ORDER BY id',
    );
    for (const [index, household] of rows.entries()) {
      try {
        const outcome = await runDueDraft(pool, household.id);
        console.log(JSON.stringify({ household: index + 1, ...outcome }));
        if (outcome.status === 'failed') process.exitCode = 1;
      } catch (error) {
        console.error(
          'Could not check due meal drafts for household ' + (index + 1) + '.',
          error,
        );
        process.exitCode = 1;
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch(() => {
  console.error(
    'Could not start the scheduled draft runner. Verify the database and migrations.',
  );
  process.exitCode = 1;
});
