import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool, type PoolClient } from 'pg';
import {
  reconcileShoppingList,
  reducedAmount,
  rememberCategory,
} from '../../src/server/shopping';

const databaseUrl = process.env.TEST_DATABASE_URL;

test(
  'reconciliation preserves exact contributions, manual items, and review context through merge, split and removal',
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    const client = await pool.connect();
    const householdId = randomUUID(),
      weekId = randomUUID(),
      slotId = randomUUID(),
      recipeId = randomUUID(),
      flourId = randomUUID(),
      sugarId = randomUUID(),
      firstLine = randomUUID(),
      secondLine = randomUUID();

    async function revision(
      tx: PoolClient,
      number: number,
      firstQuantity: number,
      secondIngredient: string | null,
    ) {
      await tx.query(
        "INSERT INTO recipe_revisions(household_id,recipe_id,version,title) VALUES($1,$2,$3,'Cake')",
        [householdId, recipeId, number],
      );
      await tx.query(
        `INSERT INTO recipe_ingredient_lines(household_id,recipe_id,version,line_id,position,raw_text,ingredient_id,
            quantity_numerator,quantity_denominator,original_unit,unit_code)
       VALUES($1,$2,$3,$4,1,'flour',$5,$6,1,'cup','cup')`,
        [householdId, recipeId, number, firstLine, flourId, firstQuantity],
      );
      if (secondIngredient)
        await tx.query(
          `INSERT INTO recipe_ingredient_lines(household_id,recipe_id,version,line_id,position,raw_text,ingredient_id,
              quantity_numerator,quantity_denominator,original_unit,unit_code)
         VALUES($1,$2,$3,$4,2,'24 teaspoons',$5,24,1,'tsp','tsp')`,
          [householdId, recipeId, number, secondLine, secondIngredient],
        );
      await tx.query(
        'UPDATE recipes SET current_version=$3 WHERE household_id=$1 AND id=$2',
        [householdId, recipeId, number],
      );
      await tx.query(
        'UPDATE plan_slots SET recipe_version=$3 WHERE household_id=$1 AND id=$2',
        [householdId, slotId, number],
      );
    }

    try {
      await client.query('BEGIN');
      await client.query(
        "INSERT INTO household(id,name,time_zone) VALUES ($1,'Fixture','America/Phoenix')",
        [householdId],
      );
      await client.query(
        `INSERT INTO ingredients(household_id,id,normalized_key,name)
       VALUES($1,$2,'flour','Flour'),($1,$3,'sugar','Sugar')`,
        [householdId, flourId, sugarId],
      );
      await client.query('INSERT INTO recipes(household_id,id) VALUES($1,$2)', [
        householdId,
        recipeId,
      ]);
      await revision(client, 1, 1, sugarId);
      await client.query(
        `INSERT INTO week_plans(household_id,id,week_start,time_zone,editable_until,finalized_at)
       VALUES($1,$2,'2099-01-05','America/Phoenix','2099-01-12T07:00Z','2099-01-06T07:00Z')`,
        [householdId, weekId],
      );
      await client.query(
        `INSERT INTO plan_slots(household_id,plan_id,id,day_offset,recipe_id,recipe_version)
       VALUES($1,$2,$3,0,$4,1)`,
        [householdId, weekId, slotId, recipeId],
      );
      const initial = await reconcileShoppingList(client, householdId, weekId);
      const originalFlour = initial.items.find(
        (item) => item.label === 'Flour',
      )!;
      const originalSugar = initial.items.find(
        (item) => item.label === 'Sugar',
      )!;
      assert.deepEqual(originalFlour.amount, {
        numerator: '1',
        denominator: '1',
      });
      assert.deepEqual(originalSugar.amount, {
        numerator: '1',
        denominator: '2',
      });
      assert.equal(originalSugar.sources[0].originalUnit, 'tsp');
      const {
        rows: [manual],
      } = await client.query<{ id: string }>(
        `INSERT INTO shopping_items(household_id,list_id,kind,label) VALUES($1,$2,'manual','Milk') RETURNING id`,
        [householdId, initial.id],
      );
      await client.query(
        `INSERT INTO shopping_item_decisions(household_id,list_id,item_id,on_hand,purchased,override_numerator,override_denominator)
       VALUES($1,$2,$3,false,true,2,1),($1,$2,$4,true,false,NULL,NULL),($1,$2,$5,false,true,NULL,NULL)`,
        [
          householdId,
          initial.id,
          originalFlour.id,
          originalSugar.id,
          manual.id,
        ],
      );

      const unchanged = await reconcileShoppingList(
        client,
        householdId,
        weekId,
      );
      assert.equal(unchanged.revision, initial.revision);
      assert.equal(
        unchanged.items.find((item) => item.id === originalFlour.id)?.decisions
          .purchased,
        true,
      );

      await revision(client, 2, 1, flourId);
      const merged = await reconcileShoppingList(client, householdId, weekId);
      const mergedFlour = merged.items.find(
        (item) => item.kind === 'calculated',
      )!;
      assert.notEqual(mergedFlour.id, originalFlour.id);
      assert.notEqual(mergedFlour.id, originalSugar.id);
      assert.deepEqual(mergedFlour.amount, {
        numerator: '3',
        denominator: '2',
      });
      assert.equal(mergedFlour.unit, 'cup');
      assert.deepEqual(
        mergedFlour.sources.map((source) => source.id),
        [originalFlour.sources[0].id, originalSugar.sources[0].id],
      );
      assert.equal(mergedFlour.decisions.purchased, false);
      assert.equal(mergedFlour.decisions.onHand, false);
      assert.equal(mergedFlour.decisions.overrideAmount, null);
      assert.ok(
        mergedFlour.review?.contexts.find(
          (context) =>
            context.predecessorItemId === originalFlour.id &&
            context.snapshot.decisions.purchased,
        ),
      );
      assert.ok(
        mergedFlour.review?.contexts.find(
          (context) =>
            context.predecessorItemId === originalSugar.id &&
            context.snapshot.decisions.onHand,
        ),
      );
      assert.deepEqual(
        await reconcileShoppingList(client, householdId, weekId),
        merged,
      );

      await revision(client, 3, 2, sugarId);
      const split = await reconcileShoppingList(client, householdId, weekId);
      const splitItems = split.items.filter(
        (item) => item.kind === 'calculated',
      );
      assert.equal(splitItems.length, 2);
      for (const item of splitItems) {
        assert.ok(
          item.review?.contexts.some(
            (context) => context.predecessorItemId === mergedFlour.id,
          ),
        );
        assert.ok(
          item.review?.contexts.some(
            (context) => context.predecessorItemId === originalFlour.id,
          ),
        );
        assert.ok(
          ![mergedFlour.id, originalFlour.id, originalSugar.id].includes(
            item.id,
          ),
        );
      }

      await revision(client, 4, 1, null);
      const removed = await reconcileShoppingList(client, householdId, weekId);
      const surviving = removed.items.find(
        (item) => item.kind === 'calculated',
      )!;
      assert.equal(
        surviving.id,
        split.items.find((item) => item.label === 'Flour')?.id,
      );
      assert.equal(
        surviving.review?.id,
        split.items.find((item) => item.label === 'Flour')?.review?.id,
      );
      assert.ok(
        removed.removedReviews.some((review) =>
          review.contexts.some((entry) => entry.snapshot.label === 'Sugar'),
        ),
      );
      assert.equal(
        removed.items.find((item) => item.id === manual.id)?.decisions
          .purchased,
        true,
      );
      await revision(client, 5, 1, flourId);
      // Two individually valid bigint denominators can need a larger sum.
      await client.query(
        `UPDATE recipe_ingredient_lines SET quantity_numerator=1,unit_code='cup',
         quantity_denominator=CASE WHEN line_id=$4 THEN 4000000007 ELSE 4000000009 END
         WHERE household_id=$1 AND recipe_id=$2 AND version=$3`,
        [householdId, recipeId, 5, firstLine],
      );
      const largeDenominator = await reconcileShoppingList(
        client,
        householdId,
        weekId,
      );
      assert.deepEqual(
        largeDenominator.items.find((item) => item.kind === 'calculated')
          ?.amount,
        // Shown in teaspoons: 48 to the cup.
        reducedAmount(
          48n * (4000000007n + 4000000009n),
          4000000007n * 4000000009n,
        ),
      );
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    }
  },
);

test(
  'combines confidently recognized raw and structured ingredients across recipes',
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    const client = await pool.connect();
    const householdId = randomUUID();
    const firstRecipe = randomUUID();
    const secondRecipe = randomUUID();
    const weekId = randomUUID();
    const flourId = randomUUID();

    try {
      await client.query('BEGIN');
      await client.query(
        "INSERT INTO household(id,name,time_zone) VALUES ($1,'Recipe fixture','America/Phoenix')",
        [householdId],
      );
      await client.query(
        "INSERT INTO ingredients(household_id,id,normalized_key,name) VALUES ($1,$2,'flour','Flour')",
        [householdId, flourId],
      );
      await client.query(
        'INSERT INTO recipes(household_id,id) VALUES ($1,$2),($1,$3)',
        [householdId, firstRecipe, secondRecipe],
      );
      await client.query(
        "INSERT INTO recipe_revisions(household_id,recipe_id,version,title) VALUES ($1,$2,1,'Pasta'),($1,$3,1,'Cake')",
        [householdId, firstRecipe, secondRecipe],
      );
      await client.query(
        `INSERT INTO recipe_ingredient_lines(household_id,recipe_id,version,position,raw_text,ingredient_id,
          quantity_numerator,quantity_denominator,unit_code)
         VALUES ($1,$2,1,1,'1 cup flour',$4,1,1,'cup'),
                ($1,$2,1,2,'2 eggs',NULL,NULL,NULL,NULL),
                ($1,$3,1,1,'8 tablespoons flour',NULL,NULL,NULL,NULL),
                ($1,$3,1,2,'3 eggs',NULL,NULL,NULL,NULL),
                ($1,$3,1,3,'100 grams flour',NULL,NULL,NULL,NULL),
                ($1,$3,1,4,'1–2 eggs',NULL,NULL,NULL,NULL)`,
        [householdId, firstRecipe, secondRecipe, flourId],
      );
      await client.query(
        `INSERT INTO week_plans(household_id,id,week_start,time_zone,editable_until,finalized_at)
         VALUES($1,$2,'2099-01-05','America/Phoenix','2099-01-12T07:00Z','2099-01-06T07:00Z')`,
        [householdId, weekId],
      );
      await client.query(
        `INSERT INTO plan_slots(household_id,plan_id,day_offset,recipe_id,recipe_version)
         VALUES ($1,$2,0,$3,1),($1,$2,1,$4,1)`,
        [householdId, weekId, firstRecipe, secondRecipe],
      );

      const list = await reconcileShoppingList(client, householdId, weekId);
      assert.equal(list.items.length, 4);
      const volume = list.items.find((item) => item.unit === 'cup');
      const mass = list.items.find((item) => item.unit === 'g');
      const count = list.items.find((item) => item.unit === 'each');
      const ambiguous = list.items.find((item) => item.label === '1–2 eggs');
      assert.deepEqual(volume?.amount, { numerator: '3', denominator: '2' });
      assert.deepEqual(
        volume?.sources.map(({ rawText, recipeTitle }) => [
          rawText,
          recipeTitle,
        ]),
        [
          ['1 cup flour', 'Pasta'],
          ['8 tablespoons flour', 'Cake'],
        ],
      );
      assert.deepEqual(mass?.amount, { numerator: '100', denominator: '1' });
      assert.deepEqual(count?.amount, { numerator: '5', denominator: '1' });
      assert.equal(count?.sources.length, 2);
      assert.equal(ambiguous?.amount, null);
      assert.deepEqual(
        await reconcileShoppingList(client, householdId, weekId),
        list,
      );

      // One item has a stored ingredient and the other only recipe text.
      for (const [item, category] of [
        [volume, 'carb'],
        [count, 'protein'],
      ] as const)
        await rememberCategory(
          client,
          householdId,
          list.id,
          item!.id,
          category,
        );
      const sorted = await reconcileShoppingList(client, householdId, weekId);
      const later = (id: string) => sorted.items.find((item) => item.id === id);
      assert.equal(later(volume!.id)?.category, 'carb');
      assert.equal(later(count!.id)?.category, 'protein');
      assert.equal(later(volume!.id)?.review, null);
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    }
  },
);
