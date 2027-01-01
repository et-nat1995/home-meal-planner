import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { listHouseholdRecipes } from '../../src/server/recipes';

const databaseUrl = process.env.TEST_DATABASE_URL;

test(
  'the recipe list covers a library of more than 50 recipes',
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    const householdId = randomUUID();
    const personId = randomUUID();
    try {
      await pool.query(
        "INSERT INTO household(id,name,time_zone) VALUES($1,'Big library','UTC')",
        [householdId],
      );
      await pool.query(
        "INSERT INTO household_person(id,display_name) VALUES($1,'Cook')",
        [personId],
      );
      await pool.query(
        'INSERT INTO household_member(household_id,person_id,seat) VALUES($1,$2,1)',
        [householdId, personId],
      );
      await pool.query(
        `WITH added AS (
           INSERT INTO recipes(household_id) SELECT $1 FROM generate_series(1,60)
           RETURNING household_id,id
         )
         INSERT INTO recipe_revisions(household_id,recipe_id,version,title)
         SELECT household_id,id,1,'Recipe' FROM added`,
        [householdId],
      );
      const list = await listHouseholdRecipes(pool, {
        householdId,
        personId,
        displayName: 'Cook',
      });
      assert.equal(list.recipes.length, 60);
      assert.equal(list.hasMore, false);
    } finally {
      await pool.end();
    }
  },
);
