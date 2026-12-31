import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pool } from 'pg';
import { createAuth } from '../../src/server/auth';

const origin = process.env.TEST_APP_ORIGIN;
const databaseUrl = process.env.TEST_DATABASE_URL;
if (!origin || !databaseUrl) {
  throw new Error('Run this test with npm run test:integration');
}

const householdId = 'planner-http-home';
const password = 'local-test-password-1234';
const amount = (numerator: string, denominator = '1') => ({
  numerator,
  denominator,
});

function upcomingMonday() {
  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() + 7 + ((8 - monday.getUTCDay()) % 7));
  return monday.toISOString().slice(0, 10);
}

function http(
  path: string,
  options: {
    method?: string;
    cookie?: string;
    tag?: string;
    body?: unknown;
    requestOrigin?: string;
  } = {},
) {
  const { method = 'GET', cookie, tag, body, requestOrigin = origin } = options;
  const headers = new Headers({ origin: requestOrigin! });
  if (cookie) headers.set('cookie', cookie);
  if (tag) headers.set('if-match', tag);
  if (body !== undefined) headers.set('content-type', 'application/json');
  return fetch(`${origin}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
}

async function expectStatus(response: Response, status: number) {
  if (response.status !== status) {
    const reply = (await response.text()).slice(0, 500);
    assert.fail(
      `${response.url}: expected ${status}, received ${response.status}: ${reply}`,
    );
  }
  return response;
}

function etag(response: Response): string {
  const tag = response.headers.get('etag');
  assert.ok(tag, `${response.url} should include an ETag`);
  return tag;
}

async function memberCookie(pool: Pool, seat: number) {
  const email = `planner-member-${seat}@example.test`;
  const personId = `planner-http-person-${seat}`;
  const name = `Planner test member ${seat}`;
  const bootstrap = createAuth(pool, { allowSignUp: true });
  const { user } = await bootstrap.api.signUpEmail({
    body: { email, password, name },
  });
  await pool.query(
    'INSERT INTO household_person (id, display_name) VALUES ($1, $2)',
    [personId, name],
  );
  await pool.query(
    'INSERT INTO identity_link (auth_user_id, person_id) VALUES ($1, $2)',
    [user.id, personId],
  );
  await pool.query(
    'INSERT INTO household_member (household_id, person_id, seat) VALUES ($1, $2, $3)',
    [householdId, personId, seat],
  );
  const signedIn = await expectStatus(
    await http('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email, password },
    }),
    200,
  );
  const session = signedIn.headers.getSetCookie().find((cookie) => {
    return cookie.split('=', 1)[0].endsWith('session_token');
  });
  assert.ok(session);
  return session.split(';', 1)[0];
}

type Decision = { purchased: boolean };
type ShoppingItem = {
  id: string;
  amount: { numerator: string; denominator: string };
  decisions: Decision;
  review: { contexts: { snapshot: { decisions: Decision } }[] } | null;
};
type ShoppingListReply = {
  mode?: string;
  list: { id: string; items: ShoppingItem[] };
};

test('both household members can plan and shop, with protected stale writes and review after a recipe change', async (t) => {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query(
      'INSERT INTO household (id, name, time_zone) VALUES ($1, $2, $3)',
      [householdId, 'Planner HTTP test home', 'America/Phoenix'],
    );
    const owner = await memberCookie(pool, 1);
    const otherMember = await memberCookie(pool, 2);
    const privatePage = await expectStatus(
      await http('/household', { cookie: owner }),
      200,
    );
    const privateHtml = await privatePage.text();
    assert.match(privateHtml, /<strong>Private household<\/strong>/);
    assert.match(privateHtml, /Planner test member 1/);
    assert.doesNotMatch(privateHtml, /Household access required\./);
    const rejectedPage = await expectStatus(await http('/household'), 200);
    assert.match(await rejectedPage.text(), /Household access required\./);
    const demoPage = await expectStatus(await http('/'), 200);
    const demoHtml = await demoPage.text();
    assert.match(demoHtml, /<strong>Sample preview<\/strong>/);
    assert.match(demoHtml, /Lemon herb chicken/);
    assert.doesNotMatch(demoHtml, /<strong>Private household<\/strong>/);
    assert.doesNotMatch(demoHtml, /Planner test member 1/);

    const monday = upcomingMonday();
    const recipesPath = '/api/v1/recipes';
    const weekPath = `/api/v1/weeks/${monday}`;
    const slotPath = `${weekPath}/slots/${monday}/dinner`;
    const listPath = `${weekPath}/shopping-list`;

    await expectStatus(await http(weekPath), 401);
    const initialRecipe = {
      title: 'Flatbread',
      ingredients: [
        {
          rawText: '1 cup flour',
          amount: amount('1'),
          unitCode: 'cup',
          originalUnit: 'cup',
          ingredientName: 'flour',
        },
      ],
      steps: ['Mix and cook.'],
    };
    const created = await expectStatus(
      await http(recipesPath, {
        method: 'POST',
        cookie: owner,
        body: initialRecipe,
      }),
      201,
    );
    assert.equal(created.headers.get('cache-control'), 'private, no-store');
    const { recipe } = await created.json();
    assert.equal(recipe.title, initialRecipe.title);
    assert.equal(typeof recipe.id, 'string');
    const recipePath = `${recipesPath}/${recipe.id}`;

    const opened = await expectStatus(
      await http(weekPath, { cookie: owner }),
      200,
    );
    const originalTag = etag(opened);
    const otherOpened = await expectStatus(
      await http(weekPath, { cookie: otherMember }),
      200,
    );
    assert.equal(etag(otherOpened), originalTag);
    assert.equal((await opened.json()).mode, 'draft');

    const assignment = { kind: 'recipe', recipeId: recipe.id };
    await expectStatus(
      await http(slotPath, {
        method: 'PUT',
        cookie: owner,
        tag: originalTag,
        body: assignment,
        requestOrigin: 'https://cross-origin.example.test',
      }),
      403,
    );
    await expectStatus(
      await http(slotPath, { method: 'PUT', cookie: owner, body: assignment }),
      428,
    );
    await expectStatus(
      await http(slotPath, {
        method: 'PUT',
        cookie: owner,
        tag: originalTag,
        body: { kind: 'note', text: 'x'.repeat(200_000) },
      }),
      413,
    );
    const assigned = await expectStatus(
      await http(slotPath, {
        method: 'PUT',
        cookie: owner,
        tag: originalTag,
        body: assignment,
      }),
      200,
    );
    const planTag = etag(assigned);
    assert.notEqual(planTag, originalTag);
    const assignedPlan = await assigned.json();
    assert.equal(assignedPlan.days[0].dinner.recipeId, recipe.id);
    assert.equal(assignedPlan.days[0].dinner.title, initialRecipe.title);

    const stale = await expectStatus(
      await http(slotPath, {
        method: 'PUT',
        cookie: otherMember,
        tag: originalTag,
        body: {
          kind: 'note',
          text: 'This stale edit must not overwrite dinner',
        },
      }),
      412,
    );
    assert.equal(etag(stale), planTag);
    assert.deepEqual((await stale.json()).error, {
      code: 'STALE_REVISION',
      message: 'This plan changed. Reload it before saving.',
      currentRevision: planTag,
    });

    const finalized = await expectStatus(
      await http(`${weekPath}/finalize`, {
        method: 'POST',
        cookie: owner,
        tag: planTag,
      }),
      200,
    );
    assert.equal((await finalized.json()).mode, 'finalized');
    const finalizedTag = etag(finalized);
    await expectStatus(
      await http(`${weekPath}/finalize`, {
        method: 'POST',
        cookie: owner,
        tag: planTag,
      }),
      412,
    );
    assert.notEqual(finalizedTag, planTag);

    const loaded = await expectStatus(
      await http(listPath, { cookie: owner }),
      200,
    );
    const initialListTag = etag(loaded);
    const { mode, list: initialList }: ShoppingListReply = await loaded.json();
    assert.equal(mode, 'finalized');
    assert.equal(initialList.items.length, 1);
    const [initialItem] = initialList.items;
    assert.deepEqual(initialItem.amount, amount('1'));
    assert.equal(initialItem.decisions.purchased, false);
    const itemPath = `${listPath}/items/${initialItem.id}`;
    const checked = await expectStatus(
      await http(itemPath, {
        method: 'PATCH',
        cookie: owner,
        tag: initialListTag,
        body: { purchased: true },
      }),
      200,
    );
    const checkedTag = etag(checked);
    assert.notEqual(checkedTag, initialListTag);

    const invalidPurchase = await expectStatus(
      await http(itemPath, {
        method: 'PATCH',
        cookie: owner,
        tag: checkedTag,
        body: { purchased: 'yes' },
      }),
      422,
    );
    assert.deepEqual((await invalidPurchase.json()).error, {
      code: 'VALIDATION_FAILED',
      message: 'Check the shopping list fields and try again.',
    });

    // Separate authenticated client re-opens the list, without any client cache.
    const reloaded = await expectStatus(
      await http(listPath, { cookie: otherMember }),
      200,
    );
    assert.equal(etag(reloaded), checkedTag);
    const { list: reloadedList }: ShoppingListReply = await reloaded.json();
    assert.equal(reloadedList.id, initialList.id);
    assert.equal(reloadedList.items[0].id, initialItem.id);
    assert.equal(reloadedList.items[0].decisions.purchased, true);
    assert.equal(reloadedList.items[0].review, null);

    const currentRecipe = await expectStatus(
      await http(recipePath, { cookie: otherMember }),
      200,
    );
    const { recipe: existing } = await currentRecipe.json();
    const lineId = existing.ingredients[0].id;
    assert.equal(typeof lineId, 'string');
    const updatedRecipe = await expectStatus(
      await http(recipePath, {
        method: 'PATCH',
        cookie: otherMember,
        tag: etag(currentRecipe),
        body: {
          ...initialRecipe,
          ingredients: [
            {
              ...initialRecipe.ingredients[0],
              id: lineId,
              rawText: '1 1/2 cups flour',
              amount: amount('3', '2'),
            },
          ],
        },
      }),
      200,
    );
    const staleRecipe = await expectStatus(
      await http(recipePath, {
        method: 'PATCH',
        cookie: owner,
        tag: etag(currentRecipe),
        body: initialRecipe,
      }),
      412,
    );
    assert.equal(etag(staleRecipe), etag(updatedRecipe));
    assert.deepEqual((await staleRecipe.json()).error, {
      code: 'STALE_REVISION',
      message: 'This recipe changed. Reload it before saving.',
      currentRevision: etag(updatedRecipe),
    });

    const ratingsPath = `${recipePath}/ratings`;
    const ratings = await expectStatus(
      await http(ratingsPath, { cookie: owner }),
      200,
    );
    const updatedRatings = await expectStatus(
      await http(ratingsPath, {
        method: 'PATCH',
        cookie: owner,
        tag: etag(ratings),
        body: { adult: 4 },
      }),
      200,
    );
    const staleRatings = await expectStatus(
      await http(ratingsPath, {
        method: 'PATCH',
        cookie: otherMember,
        tag: etag(ratings),
        body: { adult: 5 },
      }),
      412,
    );
    assert.equal(etag(staleRatings), etag(updatedRatings));
    assert.deepEqual((await staleRatings.json()).error, {
      code: 'STALE_REVISION',
      message: 'These ratings changed. Reload them before saving.',
      currentRevision: etag(updatedRatings),
    });

    const changed = await expectStatus(
      await http(listPath, { cookie: owner }),
      200,
    );
    const changedTag = etag(changed);
    assert.notEqual(changedTag, checkedTag);
    const stalePurchase = await expectStatus(
      await http(itemPath, {
        method: 'PATCH',
        cookie: otherMember,
        tag: checkedTag,
        body: { purchased: true },
      }),
      412,
    );
    assert.equal(etag(stalePurchase), changedTag);
    assert.deepEqual((await stalePurchase.json()).error, {
      code: 'STALE_REVISION',
      message: 'This shopping list changed. Reload it before saving.',
      currentRevision: changedTag,
    });
    const { list: changedList }: ShoppingListReply = await changed.json();
    assert.equal(changedList.id, initialList.id);
    assert.equal(changedList.items.length, 1);
    const [changedItem] = changedList.items;
    assert.equal(
      changedItem.id,
      initialItem.id,
      'the same contribution keeps its item ID',
    );
    assert.deepEqual(changedItem.amount, amount('3', '2'));
    assert.equal(changedItem.decisions.purchased, false);
    assert.ok(
      changedItem.review?.contexts.some(
        ({ snapshot }) => snapshot.decisions.purchased,
      ),
      'the old purchase is preserved only as inactive context',
    );
    await t.test(
      'reconciliation failure rolls back recipe, plan and list',
      async () => {
        const paths = [recipePath, weekPath, listPath];
        async function snapshot() {
          return Promise.all(
            paths.map(async (path) => {
              const response = await expectStatus(
                await http(path, { cookie: owner }),
                200,
              );
              return { tag: etag(response), body: await response.json() };
            }),
          );
        }
        const before = await snapshot();
        const revisionCount = async () =>
          (
            await pool.query(
              'SELECT count(*) FROM recipe_revisions WHERE household_id = $1 AND recipe_id = $2',
              [householdId, recipe.id],
            )
          ).rows[0].count;
        const versions = await revisionCount();
        await pool.query(`
        CREATE FUNCTION planner_test_reconcile_failure() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'Synthetic reconciliation failure';
        END;
        $$;
        CREATE TRIGGER planner_test_reconcile_failure
        BEFORE INSERT OR UPDATE OR DELETE ON shopping_items
        FOR EACH ROW WHEN (pg_trigger_depth() = 0)
        EXECUTE FUNCTION planner_test_reconcile_failure();
      `);
        try {
          const failed = await expectStatus(
            await http(recipePath, {
              method: 'PATCH',
              cookie: owner,
              tag: before[0].tag,
              body: {
                title: 'Must not be saved',
                ingredients: [
                  {
                    rawText: '2 cups sugar',
                    amount: amount('2'),
                    unitCode: 'cup',
                    originalUnit: 'cup',
                    ingredientName: 'sugar',
                  },
                ],
                steps: ['Mix.'],
              },
            }),
            500,
          );
          assert.equal((await failed.json()).error.code, 'RECIPE_SAVE_FAILED');
        } finally {
          await pool.query(`
          DROP TRIGGER planner_test_reconcile_failure ON shopping_items;
          DROP FUNCTION planner_test_reconcile_failure();
        `);
        }
        assert.deepEqual(await snapshot(), before);
        assert.equal(await revisionCount(), versions);
      },
    );

    await t.test(
      'cutoff makes a week read-only and pins its historical recipe',
      async () => {
        const previousMonday = new Date(`${monday}T00:00:00Z`);
        previousMonday.setUTCDate(previousMonday.getUTCDate() - 21);
        const past = previousMonday.toISOString().slice(0, 10);
        const editable = await expectStatus(
          await http(weekPath, { cookie: owner }),
          200,
        );
        const latest = await expectStatus(
          await http(recipePath, { cookie: owner }),
          200,
        );
        const week = await editable.json();
        const { recipe: latestRecipe } = await latest.json();
        assert.equal(week.canEdit, true);
        assert.equal(week.days[0].editable, true);
        const beforeCutoff = await expectStatus(
          await http(`${weekPath}/slots/${week.days[1].date}/dinner`, {
            method: 'PUT',
            cookie: owner,
            tag: etag(editable),
            body: { kind: 'note', text: 'Saved before cutoff' },
          }),
          200,
        );
        const originalDinner = (await beforeCutoff.json()).days[0].dinner;

        // Move the synthetic week to a past Monday, preserving its schema-required
        // local midnight cutoff and its existing plan/recipe/list relationships.
        await pool.query(
          `UPDATE week_plans
        SET week_start = $3::date,
            editable_until = ($3::date + 7)::timestamp AT TIME ZONE time_zone,
            finalized_at = ($3::date + 6)::timestamp AT TIME ZONE time_zone
        WHERE household_id = $1 AND week_start = $2::date`,
          [householdId, monday, past],
        );
        const historicalPath = `/api/v1/weeks/${past}`;
        const blocked = await expectStatus(
          await http(`${historicalPath}/slots/${past}/dinner`, {
            method: 'PUT',
            cookie: owner,
            tag: etag(beforeCutoff),
            body: { kind: 'note', text: 'Must not be saved after cutoff' },
          }),
          409,
        );
        assert.equal((await blocked.json()).error.code, 'WEEK_READ_ONLY');
        const historical = await expectStatus(
          await http(historicalPath, { cookie: owner }),
          200,
        );
        const historicalTag = etag(historical);
        const historicalPlan = await historical.json();
        assert.equal(historicalPlan.mode, 'historical');
        assert.equal(historicalPlan.days[0].editable, false);
        assert.deepEqual(historicalPlan.days[0].dinner, originalDinner);
        const patched = await expectStatus(
          await http(recipePath, {
            method: 'PATCH',
            cookie: owner,
            tag: etag(latest),
            body: {
              ...initialRecipe,
              title: 'New library title',
              steps: ['New steps.'],
            },
          }),
          200,
        );
        const { recipe: newRecipe } = await patched.json();
        assert.equal(newRecipe.revision, latestRecipe.revision + 1);
        assert.equal(newRecipe.title, 'New library title');
        const reloadedWeek = await expectStatus(
          await http(historicalPath, { cookie: owner }),
          200,
        );
        assert.equal(etag(reloadedWeek), historicalTag);
        assert.deepEqual(await reloadedWeek.json(), historicalPlan);
      },
    );
  } finally {
    await pool.end();
  }
});
