import { loadEnvConfig } from '@next/env';
import { getPool } from '../src/server/db';
import { rebuildActiveShoppingLists } from '../src/server/shopping-rebuild';

async function main() {
  loadEnvConfig(process.cwd());
  const pool = getPool();
  try {
    const { rows } = await pool.query<{ id: string }>(
      'SELECT id FROM household LIMIT 2',
    );
    if (rows.length === 0) {
      console.log('No local household or shopping lists to rebuild.');
      return;
    }
    if (rows.length > 1)
      throw new Error(
        'Expected a single local household; no lists were changed.',
      );
    const { checked, changed } = await rebuildActiveShoppingLists(
      pool,
      rows[0].id,
    );
    console.log(
      'Shopping lists checked: ' + checked + '; updated: ' + changed + '.',
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    'Shopping list rebuild failed:',
    error instanceof Error ? error.message : 'unknown error',
  );
  process.exitCode = 1;
});
