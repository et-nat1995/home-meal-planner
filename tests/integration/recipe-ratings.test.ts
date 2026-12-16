import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import {
  createHouseholdRecipe,
  getHouseholdRecipe,
  getRatingETag,
  getRecipeETag,
  getRecipeRatings,
  parseManualRecipe,
  parseRatingChanges,
  patchRecipeRatings,
} from '../../src/server/recipes';

test('rating validation distinguishes felt preferences from unknown', () => {
  assert.deepEqual(parseRatingChanges({ adult: null, kids: false }), {
    adult: null,
    kids: false,
  });
  for (const input of [
    {},
    { adult: 0 },
    { adult: 1.5 },
    { adult: '4' },
    { kids: 'no' },
    { recipeId: 'x' },
  ])
    assert.equal(parseRatingChanges(input), null);
});

test(
  'private ratings are optional, revisioned, and independent of content',
  {
    skip: !process.env.TEST_DATABASE_URL,
  },
  async () => {
    const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    const suffix = randomUUID();
    const householdId = `rating-test-house-${suffix}`;
    const personId = `rating-test-person-${suffix}`;
    const otherHouseholdId = `rating-test-other-house-${suffix}`;
    const otherPersonId = `rating-test-other-person-${suffix}`;
    const member = { householdId, personId, displayName: 'Rating test' };
    const other = {
      householdId: otherHouseholdId,
      personId: otherPersonId,
      displayName: 'Other',
    };
    try {
      await pool.query(
        "INSERT INTO household (id,name,time_zone) VALUES ($1,'Ratings','America/Phoenix'), ($2,'Other','America/Phoenix')",
        [householdId, otherHouseholdId],
      );
      await pool.query(
        "INSERT INTO household_person (id,display_name) VALUES ($1,'Ratings'), ($2,'Other')",
        [personId, otherPersonId],
      );
      await pool.query(
        'INSERT INTO household_member (household_id,person_id,seat) VALUES ($1,$2,1), ($3,$4,1)',
        [householdId, personId, otherHouseholdId, otherPersonId],
      );
      const input = parseManualRecipe({
        title: 'Pasta',
        ingredients: ['1 box of pasta'],
        steps: ['Cook.'],
      });
      assert.ok(input);
      const recipe = await createHouseholdRecipe(pool, member, input);
      assert.ok(recipe);
      const unknown = { adult: null, kids: null, revision: 0 };
      assert.deepEqual(
        await getRecipeRatings(pool, member, recipe.id),
        unknown,
      );
      assert.equal(await getRecipeRatings(pool, other, recipe.id), null);
      assert.deepEqual(
        await patchRecipeRatings(
          pool,
          other,
          recipe.id,
          getRatingETag(recipe.id, 0),
          { adult: 1 },
        ),
        { kind: 'not-found' },
      );
      const saved = await patchRecipeRatings(
        pool,
        member,
        recipe.id,
        getRatingETag(recipe.id, 0),
        { adult: 5, kids: false },
      );
      assert.deepEqual(saved, {
        kind: 'ok',
        ratings: { adult: 5, kids: false, revision: 1 },
      });
      const stale = await patchRecipeRatings(
        pool,
        member,
        recipe.id,
        getRatingETag(recipe.id, 0),
        { adult: 2 },
      );
      assert.equal(stale.kind, 'precondition');
      if (stale.kind === 'precondition') assert.equal(stale.error.status, 412);
      const clearAdult = await patchRecipeRatings(
        pool,
        member,
        recipe.id,
        getRatingETag(recipe.id, 1),
        { adult: null },
      );
      assert.deepEqual(clearAdult, {
        kind: 'ok',
        ratings: { adult: null, kids: false, revision: 2 },
      });
      const same = await patchRecipeRatings(
        pool,
        member,
        recipe.id,
        getRatingETag(recipe.id, 2),
        { kids: false },
      );
      assert.deepEqual(same, clearAdult);
      const unchanged = await getHouseholdRecipe(pool, member, recipe.id);
      assert.ok(unchanged);
      assert.equal(getRecipeETag(unchanged), getRecipeETag(recipe));
      assert.deepEqual(unchanged, recipe);
    } finally {
      await pool.end();
    }
  },
);
