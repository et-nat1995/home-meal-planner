import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { requireRevision } from '../contracts/revision';
import { getWeek, parseMonday, WeekError, type Week } from './weeks';

type Candidate = {
  id: string;
  version: number;
  adult?: number | null;
  kids?: boolean | null;
  /** Planned in the two weeks before this one. */
  recent?: boolean;
};
type Slot = { dayOffset: number; recipeId: string | null };
type Membership = { householdId: string; personId: string };

const dinnerOffsets = [0, 1, 2, 3] as const;

function preference(candidate: Candidate) {
  const adult = candidate.adult;
  const adultPreference = adult == null || adult === 3 ? 0 : adult > 3 ? 1 : -1;
  const kidsPreference = candidate.kids == null ? 0 : candidate.kids ? 1 : -1;
  // A recent favorite drops below unrated recipes, but stays above disliked ones.
  return adultPreference + kidsPreference - (candidate.recent ? 3 : 0);
}

export function selectDinnerSuggestions(
  monday: string,
  occupied: Slot[],
  eligible: Candidate[],
) {
  const reservedDays = new Set(occupied.map((slot) => slot.dayOffset));
  const usedRecipes = new Set(occupied.map((slot) => slot.recipeId));
  const available = Array.from(
    new Map(eligible.map((recipe) => [recipe.id, recipe])).values(),
  )
    .filter((recipe) => !usedRecipes.has(recipe.id))
    .map((recipe) => ({
      recipe,
      order: createHash('sha256')
        .update(monday + ':' + recipe.id)
        .digest('hex'),
    }))
    // Only recorded preferences move a recipe above or below neutral.
    // A stable weekly tie-breaker varies the menu without random retries.
    .sort(
      (a, b) =>
        preference(b.recipe) - preference(a.recipe) ||
        a.order.localeCompare(b.order) ||
        a.recipe.id.localeCompare(b.recipe.id),
    );
  return dinnerOffsets
    .filter((offset) => !reservedDays.has(offset))
    .flatMap((dayOffset, index) =>
      available[index] ? [{ dayOffset, recipe: available[index].recipe }] : [],
    );
}

export async function withSuggestionHouseholdLock<T>(
  pool: Pool,
  householdId: string,
  task: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const tenant = await client.query(
      'SELECT id FROM household WHERE id=$1 FOR UPDATE',
      [householdId],
    );
    if (!tenant.rowCount)
      throw new WeekError(404, 'NOT_FOUND', 'Household not found.');
    const result = await task(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function addToDraft(
  client: PoolClient,
  householdId: string,
  week: Week,
) {
  if (week.mode !== 'draft') return 0;
  const { weekStart } = week;
  const rows = await client.query<Slot>(
    `SELECT s.day_offset AS "dayOffset", s.recipe_id AS "recipeId"
       FROM plan_slots s JOIN week_plans w ON (s.household_id,s.plan_id)=(w.household_id,w.id)
      WHERE s.household_id=$1 AND w.week_start=$2::date`,
    [householdId, weekStart],
  );
  const candidates = await client.query<Candidate>(
    `SELECT r.id, r.current_version AS version, rt.adult, rt.kids,
            EXISTS (
              SELECT 1 FROM plan_slots s
                JOIN week_plans w ON (w.household_id,w.id)=(s.household_id,s.plan_id)
               WHERE (s.household_id,s.recipe_id)=(r.household_id,r.id)
                 AND w.week_start >= $2::date - 14 AND w.week_start < $2::date
            ) AS recent
       FROM recipes r
       LEFT JOIN recipe_ratings rt ON (rt.household_id,rt.recipe_id)=(r.household_id,r.id)
      WHERE r.household_id=$1 AND r.archived_at IS NULL`,
    [householdId, weekStart],
  );
  const picks = selectDinnerSuggestions(weekStart, rows.rows, candidates.rows);
  if (!picks.length) return 0;
  const established = await client.query<{ id: string }>(
    `UPDATE week_plans SET revision=revision+1
       WHERE household_id=$1 AND week_start=$2::date AND finalized_at IS NULL
         AND statement_timestamp() < editable_until RETURNING id`,
    [householdId, weekStart],
  );
  const plan =
    established.rows[0] ??
    (
      await client.query<{ id: string }>(
        `INSERT INTO week_plans(household_id,week_start,time_zone,editable_until)
       SELECT id,$2::date,time_zone,(($2::date + 7)::timestamp AT TIME ZONE time_zone)
         FROM household WHERE id=$1 AND statement_timestamp() < (($2::date + 7)::timestamp AT TIME ZONE time_zone)
       ON CONFLICT (household_id,week_start) DO NOTHING
       RETURNING id`,
        [householdId, weekStart],
      )
    ).rows[0];
  if (!plan)
    throw new WeekError(
      409,
      'WEEK_READ_ONLY',
      'This week can no longer be changed.',
    );
  for (const { dayOffset, recipe } of picks)
    await client.query(
      `INSERT INTO plan_slots(household_id,plan_id,day_offset,recipe_id,recipe_version)
         VALUES($1,$2,$3,$4,$5)`,
      [householdId, plan.id, dayOffset, recipe.id, recipe.version],
    );
  return picks.length;
}

export async function fillDraftSuggestions(
  pool: Pool,
  member: Membership,
  monday: string,
  ifMatch: string | null,
) {
  parseMonday(monday);
  return withSuggestionHouseholdLock(
    pool,
    member.householdId,
    async (client) => {
      const membership = await client.query(
        `SELECT person_id FROM household_member
        WHERE household_id=$1 AND person_id=$2 AND revoked_at IS NULL FOR SHARE`,
        [member.householdId, member.personId],
      );
      if (!membership.rowCount)
        throw new WeekError(
          403,
          'HOUSEHOLD_ACCESS_REQUIRED',
          'Household access is required.',
        );
      const week = await getWeek(client, member.householdId, monday);
      if (week.mode === 'historical')
        throw new WeekError(
          409,
          'WEEK_READ_ONLY',
          'This week is historical and cannot be changed.',
        );
      const check = requireRevision(ifMatch, week.revision);
      if (!check.ok) {
        if (check.status === 412)
          throw new WeekError(
            412,
            check.code,
            'This plan changed. Reload it before saving.',
            check.currentETag,
          );
        throw new WeekError(
          check.status,
          check.code,
          'Supply the current plan revision in If-Match.',
        );
      }
      if (week.mode === 'finalized')
        throw new WeekError(
          409,
          'WEEK_FINALIZED',
          'Suggestions do not change finalized weeks.',
        );
      const filled = await addToDraft(client, member.householdId, week);
      return filled ? getWeek(client, member.householdId, monday) : week;
    },
  );
}
