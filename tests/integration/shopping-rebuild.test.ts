import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { rebuildActiveShoppingLists } from '../../src/server/shopping-rebuild';

const databaseUrl = process.env.TEST_DATABASE_URL;

test(
  'rebuilds only existing finalized, editable lists; repeat is a no-op',
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    const hh = randomUUID(),
      active = randomUUID(),
      historical = randomUUID(),
      recipe = randomUUID();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "INSERT INTO household(id,name,time_zone) VALUES($1,'Rebuild fixture','UTC')",
        [hh],
      );
      await client.query(
        `INSERT INTO week_plans(household_id,id,week_start,time_zone,editable_until,finalized_at)
      VALUES($1,$2,'2099-01-05','UTC','2099-01-12T00:00Z','2099-01-06T00:00Z'),
            ($1,$3,'2020-01-06','UTC','2020-01-13T00:00Z','2020-01-07T00:00Z')`,
        [hh, active, historical],
      );
      await client.query('INSERT INTO recipes(household_id,id) VALUES($1,$2)', [
        hh,
        recipe,
      ]);
      await client.query(
        "INSERT INTO recipe_revisions(household_id,recipe_id,version,title) VALUES($1,$2,1,'Fixture')",
        [hh, recipe],
      );
      await client.query(
        "INSERT INTO recipe_ingredient_lines(household_id,recipe_id,version,position,raw_text) VALUES($1,$2,1,1,'1 cup flour')",
        [hh, recipe],
      );
      await client.query(
        'INSERT INTO plan_slots(household_id,plan_id,day_offset,recipe_id,recipe_version) VALUES($1,$2,0,$4,1),($1,$3,0,$4,1)',
        [hh, active, historical, recipe],
      );
      await client.query(
        'INSERT INTO shopping_lists(household_id,plan_id) VALUES($1,$2),($1,$3)',
        [hh, active, historical],
      );
      await client.query('COMMIT');

      assert.deepEqual(await rebuildActiveShoppingLists(pool, hh), {
        checked: 1,
        changed: 1,
      });
      assert.deepEqual(await rebuildActiveShoppingLists(pool, hh), {
        checked: 1,
        changed: 0,
      });
      const stored = await pool.query(
        'SELECT plan_id,revision FROM shopping_lists WHERE household_id=$1',
        [hh],
      );
      const revisions = new Map(
        stored.rows.map((row) => [row.plan_id, row.revision]),
      );
      assert.equal(revisions.get(active), 2);
      assert.equal(revisions.get(historical), 1);
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    }
  },
);
