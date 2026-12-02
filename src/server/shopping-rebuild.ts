import type { Pool } from 'pg';
import { revisionTag } from '../contracts/revision';
import { reconcileShoppingList } from './shopping';

/** An operator repair for stored lists written by earlier matching logic. */
export async function rebuildActiveShoppingLists(
  pool: Pool,
  householdId: string,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query(
      'SELECT id FROM household WHERE id=$1 FOR UPDATE',
      [householdId],
    );
    if (!locked.rowCount) throw new Error('Local household not found.');
    const { rows } = await client.query<{
      plan_id: string;
      list_id: string;
      revision: number;
    }>(
      `SELECT p.id AS plan_id, l.id AS list_id, l.revision
         FROM week_plans p JOIN shopping_lists l
           ON (l.household_id,l.plan_id)=(p.household_id,p.id)
        WHERE p.household_id=$1 AND p.finalized_at IS NOT NULL
          AND p.editable_until > statement_timestamp()
        ORDER BY p.week_start`,
      [householdId],
    );
    let changed = 0;
    for (const row of rows) {
      const result = await reconcileShoppingList(
        client,
        householdId,
        row.plan_id,
      );
      if (result.revision !== revisionTag('list', row.list_id, row.revision))
        changed++;
    }
    await client.query('COMMIT');
    return { checked: rows.length, changed };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
