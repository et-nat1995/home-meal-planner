import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import {
  dueDraftMonday,
  runDueDraft,
} from '../../src/server/scheduled-suggestions';
import { fillDraftSuggestions } from '../../src/server/suggestions';
import {
  finalizeWeek,
  getWeek,
  saveDinner,
  WeekError,
} from '../../src/server/weeks';

const databaseUrl = process.env.TEST_DATABASE_URL;

async function household(pool: Pool, zone: string) {
  const householdId = randomUUID();
  const personId = randomUUID();
  await pool.query(
    'INSERT INTO household (id,name,time_zone) VALUES($1,$2,$3)',
    [householdId, 'Suggestions test household', zone],
  );
  await pool.query(
    "INSERT INTO household_person(id,display_name) VALUES($1,'Test cook')",
    [personId],
  );
  await pool.query(
    'INSERT INTO household_member(household_id,person_id,seat) VALUES ($1,$2,1)',
    [householdId, personId],
  );
  return { householdId, personId };
}

async function recipe(
  pool: Pool,
  householdId: string,
  title: string,
  archived = false,
) {
  const id = randomUUID();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'INSERT INTO recipes(household_id,id,archived_at) VALUES($1,$2,CASE WHEN $3 THEN now() END)',
      [householdId, id, archived],
    );
    await client.query(
      'INSERT INTO recipe_revisions(household_id,recipe_id,version,title) VALUES($1,$2,1,$3)',
      [householdId, id, title],
    );
    await client.query('COMMIT');
    return id;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

test(
  'manual suggestions preserve notes and deliberate clears, and reject stale and finalized writes',
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const member = await household(pool, 'America/Phoenix');
      const { householdId } = member;
      const bread = await recipe(pool, householdId, 'Bread');
      const soup = await recipe(pool, householdId, 'Soup');
      await recipe(pool, householdId, 'Archived', true);
      const monday = '2099-01-05';
      const initial = await getWeek(pool, householdId, monday);
      const mondayNote = await saveDinner(
        pool,
        member,
        monday,
        monday,
        initial.revision,
        {
          kind: 'note',
          text: 'Leftovers',
        },
      );
      const tuesday = '2099-01-06';
      const tuesdaySet = await saveDinner(
        pool,
        member,
        monday,
        tuesday,
        mondayNote.revision,
        {
          kind: 'recipe',
          recipeId: bread,
        },
      );
      const tuesdayClear = await saveDinner(
        pool,
        member,
        monday,
        tuesday,
        tuesdaySet.revision,
        null,
      );
      await assert.rejects(
        fillDraftSuggestions(pool, member, monday, initial.revision),
        (error) =>
          error instanceof WeekError && error.code === 'STALE_REVISION',
      );
      const draft = await fillDraftSuggestions(
        pool,
        member,
        monday,
        tuesdayClear.revision,
      );
      assert.deepEqual(draft.days[0].dinner, {
        kind: 'note',
        text: 'Leftovers',
      });
      assert.equal(draft.days[1].dinner, null);
      const suggested = draft.days.slice(2, 4).map((day) => day.dinner);
      assert.deepEqual(
        new Set(
          suggested.map((dinner) =>
            dinner?.kind === 'recipe' ? dinner.recipeId : null,
          ),
        ),
        new Set([bread, soup]),
      );
      assert.equal(
        (await fillDraftSuggestions(pool, member, monday, draft.revision))
          .revision,
        draft.revision,
      );
      const finalized = await finalizeWeek(
        pool,
        member,
        monday,
        draft.revision,
      );
      await assert.rejects(
        fillDraftSuggestions(pool, member, monday, finalized.revision),
        (error) =>
          error instanceof WeekError && error.code === 'WEEK_FINALIZED',
      );
    } finally {
      await pool.end();
    }
  },
);

test(
  'favorites do not repeat every week when there are other recipes',
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const member = await household(pool, 'UTC');
      const { householdId } = member;
      for (let index = 0; index < 8; index++) {
        const id = await recipe(pool, householdId, 'Recipe ' + index);
        if (index < 4)
          await pool.query(
            'INSERT INTO recipe_ratings(household_id,recipe_id,adult,kids) VALUES($1,$2,5,true)',
            [householdId, id],
          );
      }
      const planned: (string | null)[][] = [];
      for (const monday of ['2099-01-05', '2099-01-12']) {
        const { revision } = await getWeek(pool, householdId, monday);
        const week = await fillDraftSuggestions(pool, member, monday, revision);
        planned.push(
          week.days
            .slice(0, 4)
            .map(({ dinner }) =>
              dinner?.kind === 'recipe' ? dinner.recipeId : null,
            ),
        );
      }
      assert.equal(new Set(planned.flat()).size, 8);
    } finally {
      await pool.end();
    }
  },
);

test(
  'concurrent scheduled invocations record one result per household and week',
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const { rows } = await pool.query<{
        zone: string;
        date: string;
        hour: number;
      }>(
        `SELECT zone, to_char(now() AT TIME ZONE zone,'YYYY-MM-DD') AS date,
              extract(hour FROM now() AT TIME ZONE zone)::int AS hour
         FROM unnest(ARRAY['Pacific/Kiritimati','Etc/GMT+12']) AS zone`,
      );
      // Opposite offsets make at least one local calendar date/time eligible.
      const location = rows.find((row) => dueDraftMonday(row.date, row.hour))!;
      assert.ok(location);
      const member = await household(pool, location.zone);
      const { householdId } = member;
      const expected = await recipe(pool, householdId, 'Soup');
      const results = await Promise.all([
        runDueDraft(pool, householdId),
        runDueDraft(pool, householdId),
      ]);
      assert.deepEqual(results.map((result) => result.status).sort(), [
        'already-complete',
        'succeeded',
      ]);
      const week = results.find((result) => result.status === 'succeeded');
      assert.ok(week && 'weekStart' in week);
      const draft = await getWeek(pool, householdId, week.weekStart);
      const dinner = draft.days[0].dinner;
      assert.ok(dinner?.kind === 'recipe');
      assert.equal(dinner.recipeId, expected);
      assert.equal(draft.days[1].dinner, null);
      const job = await pool.query<{ attempts: number; status: string }>(
        'SELECT attempts,status FROM draft_generation_jobs WHERE household_id=$1',
        [householdId],
      );
      assert.deepEqual(job.rows, [{ attempts: 1, status: 'succeeded' }]);
    } finally {
      await pool.end();
    }
  },
);
