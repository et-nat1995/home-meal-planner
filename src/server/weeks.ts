import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { requireRevision, revisionTag } from '../contracts/revision';
import {
  calendarForWeek,
  type CalendarLabel,
  type CalendarScheme,
} from './calendar';
import { reconcileShoppingList } from './shopping';

export type Dinner =
  | { kind: 'note'; text: string }
  | {
      kind: 'recipe';
      recipeId: string;
      recipeRevisionId: string;
      title: string;
      archived: boolean;
      notes: string | null;
      ingredients: { rawText: string }[];
      steps: string[];
    };
export type Week = {
  weekStart: string;
  timeZone: string;
  historicalAt: string;
  mode: 'draft' | 'finalized' | 'historical';
  revision: string;
  canEdit: boolean;
  calendar: { status: 'ready' | 'unavailable'; scheme: CalendarScheme };
  days: {
    date: string;
    editable: boolean;
    dinner: Dinner | null;
    calendarLabels: CalendarLabel[];
  }[];
  shoppingListRevision: string | null;
};
export type DinnerInput =
  { kind: 'recipe'; recipeId: string } | { kind: 'note'; text: string };

type Membership = { householdId: string; personId: string };
type WeekRow = {
  id: string | null;
  revision: number | null;
  timeZone: string;
  historicalAt: Date;
  calendarScheme: CalendarScheme | null;
  historical: boolean;
  finalized: boolean;
  listId: string | null;
  listRevision: number | null;
  slots: {
    dayOffset: number;
    recipeId: string | null;
    recipeVersion: number | null;
    note: string | null;
    title: string | null;
    archived: boolean;
    notes: string | null;
    ingredients: { rawText: string }[];
    steps: string[];
  }[];
};

export class WeekError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly currentETag?: string,
  ) {
    super(message);
  }
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dayMs = 86_400_000;

function parseDate(input: string): Date {
  if (datePattern.test(input) && !input.startsWith('0000')) {
    const date = new Date(input + 'T00:00:00.000Z');
    if (!Number.isNaN(+date) && date.toISOString().slice(0, 10) === input)
      return date;
  }
  throw new WeekError(
    422,
    'VALIDATION_FAILED',
    'Use a valid date (YYYY-MM-DD).',
  );
}

export function parseMonday(input: string): Date {
  const date = parseDate(input);
  if (date.getUTCDay() !== 1)
    throw new WeekError(
      422,
      'VALIDATION_FAILED',
      'The week must start on a Monday.',
    );
  return date;
}

function parseDayOffset(monday: string, day: string) {
  const offset = (+parseDate(day) - +parseMonday(monday)) / dayMs;
  if (offset < 0 || offset > 3)
    throw new WeekError(
      422,
      'VALIDATION_FAILED',
      'Choose a Monday–Thursday dinner in this week.',
    );
  return offset;
}

export function parseDinner(value: unknown): DinnerInput {
  if (value && typeof value === 'object' && 'kind' in value) {
    if (
      value.kind === 'recipe' &&
      'recipeId' in value &&
      typeof value.recipeId === 'string' &&
      uuidPattern.test(value.recipeId)
    )
      return { kind: 'recipe', recipeId: value.recipeId.toLowerCase() };
    if (
      value.kind === 'note' &&
      'text' in value &&
      typeof value.text === 'string'
    ) {
      const content = value.text.trim();
      if (
        content.length > 0 &&
        content.length <= 250 &&
        !content.includes('\0')
      )
        return { kind: 'note', text: content };
    }
  }
  throw new WeekError(
    422,
    'VALIDATION_FAILED',
    'Choose a recipe or enter a note of up to 250 characters.',
  );
}

function weekTag(householdId: string, monday: string, row: WeekRow) {
  if (row.id && row.revision !== null)
    return revisionTag(
      'plan',
      row.historical ? row.id + '-historical' : row.id,
      row.revision,
    );
  // Unique to the household and date, without exposing its database ID in a virtual plan.
  const key = createHash('sha256')
    .update(JSON.stringify([householdId, monday, row.timeZone, row.historical]))
    .digest('hex');
  return revisionTag('plan', key, 0);
}

function toWeek(householdId: string, monday: string, row: WeekRow): Week {
  const epoch = +parseMonday(monday);
  const calendar = calendarForWeek(monday, row.calendarScheme ?? 'diaspora');
  return {
    weekStart: monday,
    timeZone: row.timeZone,
    calendar: { status: calendar.status, scheme: calendar.scheme },
    historicalAt: row.historicalAt.toISOString(),
    revision: weekTag(householdId, monday, row),
    canEdit: !row.historical,
    mode: row.historical ? 'historical' : row.finalized ? 'finalized' : 'draft',
    shoppingListRevision:
      !row.historical && row.listId && row.listRevision !== null
        ? revisionTag('list', row.listId, row.listRevision)
        : null,
    days: Array.from({ length: 7 }, (_, offset) => {
      const item = row.slots.find((slot) => slot.dayOffset === offset);
      let dinner: Dinner | null = null;
      if (item?.recipeId && item.recipeVersion !== null && item.title !== null)
        dinner = {
          kind: 'recipe',
          recipeId: item.recipeId,
          recipeRevisionId: String(item.recipeVersion),
          title: item.title,
          archived: item.archived,
          notes: item.notes,
          ingredients: item.ingredients,
          steps: item.steps,
        };
      else if (item?.note) dinner = { kind: 'note', text: item.note };
      const date = new Date(epoch + offset * dayMs).toISOString().slice(0, 10);
      return {
        date,
        calendarLabels: calendar.byDate[date],
        editable: !row.historical && offset < 4,
        dinner,
      };
    }),
  };
}

async function readWeekRow(
  db: Pool | PoolClient,
  householdId: string,
  monday: string,
) {
  const result = await db.query<WeekRow>(
    `SELECT w.id, w.revision, coalesce(w.time_zone,h.time_zone) AS "timeZone",
            bounds.cutoff AS "historicalAt", h.calendar_scheme AS "calendarScheme",
            statement_timestamp() >= bounds.cutoff AS historical,
            w.finalized_at IS NOT NULL AS finalized,
            l.id AS "listId", l.revision AS "listRevision",
            coalesce(slots.data, '[]'::jsonb) AS slots
       FROM household h
       LEFT JOIN week_plans w ON w.household_id=h.id AND w.week_start=$2::date
       CROSS JOIN LATERAL (
         SELECT coalesce(w.editable_until, (($2::date + 7)::timestamp AT TIME ZONE h.time_zone)) AS cutoff
       ) bounds
       LEFT JOIN shopping_lists l ON l.household_id=h.id AND l.plan_id=w.id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
           'dayOffset',s.day_offset,'recipeId',s.recipe_id,'recipeVersion',s.recipe_version,
           'note',s.note,'title',v.title,'notes',v.notes,
           'ingredients',coalesce((
             SELECT jsonb_agg(jsonb_build_object('rawText',i.raw_text) ORDER BY i.position)
               FROM recipe_ingredient_lines i
              WHERE (i.household_id,i.recipe_id,i.version)=(s.household_id,s.recipe_id,s.recipe_version)
           ), '[]'::jsonb),
           'steps',coalesce((
             SELECT jsonb_agg(st.instruction ORDER BY st.position)
               FROM recipe_steps st
              WHERE (st.household_id,st.recipe_id,st.version)=(s.household_id,s.recipe_id,s.recipe_version)
           ), '[]'::jsonb),
           'archived',coalesce(r.archived_at < CASE WHEN statement_timestamp() >= bounds.cutoff
             THEN bounds.cutoff ELSE statement_timestamp() END, false)
         ) ORDER BY s.day_offset) AS data
           FROM plan_slots s
           LEFT JOIN recipe_revisions v ON (v.household_id,v.recipe_id,v.version) =
             (s.household_id,s.recipe_id,s.recipe_version)
           LEFT JOIN recipes r ON (r.household_id,r.id)=(s.household_id,s.recipe_id)
          WHERE s.household_id=h.id AND s.plan_id=w.id
       ) slots ON TRUE
      WHERE h.id=$1`,
    [householdId, monday],
  );
  const row = result.rows[0];
  if (!row) throw new WeekError(404, 'NOT_FOUND', 'Week not found.');
  return row;
}

export async function getCurrentWeekStart(
  db: Pool | PoolClient,
  householdId: string,
) {
  const result = await db.query<{ monday: string }>(
    `SELECT to_char(date_trunc('week',statement_timestamp() AT TIME ZONE time_zone),'YYYY-MM-DD') AS monday
       FROM household WHERE id=$1`,
    [householdId],
  );
  const monday = result.rows[0]?.monday;
  if (!monday) throw new WeekError(404, 'NOT_FOUND', 'Household not found.');
  return monday;
}

export async function getWeek(
  db: Pool | PoolClient,
  householdId: string,
  monday: string,
) {
  parseMonday(monday);
  return toWeek(
    householdId,
    monday,
    await readWeekRow(db, householdId, monday),
  );
}

type Command =
  | { kind: 'dinner'; offset: number; input: DinnerInput | null }
  | { kind: 'finalize' };

/** Call after session authorization; recheck membership after locking for mutation. */
async function changeWeek(
  pool: Pool,
  member: Membership,
  monday: string,
  ifMatch: string | null,
  cmd: Command,
) {
  parseMonday(monday);
  const { householdId, personId } = member;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const tenant = await client.query(
      'SELECT id FROM household WHERE id=$1 FOR UPDATE',
      [householdId],
    );
    const liveMember = await client.query(
      'SELECT person_id FROM household_member WHERE household_id=$1 AND person_id=$2 AND revoked_at IS NULL FOR SHARE',
      [householdId, personId],
    );
    if (!tenant.rowCount || !liveMember.rowCount)
      throw new WeekError(
        403,
        'HOUSEHOLD_ACCESS_REQUIRED',
        'Household access is required.',
      );
    const row = await readWeekRow(client, householdId, monday);
    if (row.historical)
      throw new WeekError(
        409,
        'WEEK_READ_ONLY',
        'This week is historical and cannot be changed.',
      );
    const precondition = requireRevision(
      ifMatch,
      weekTag(householdId, monday, row),
    );
    if (!precondition.ok) {
      if (precondition.status === 412)
        throw new WeekError(
          412,
          precondition.code,
          'This plan changed. Reload it before saving.',
          precondition.currentETag,
        );
      throw new WeekError(
        precondition.status,
        precondition.code,
        'Supply the current plan revision in If-Match.',
      );
    }
    if (cmd.kind === 'finalize' && row.finalized) {
      await client.query('COMMIT');
      return toWeek(householdId, monday, row);
    }
    let recipeId: string | null = null;
    let recipeVersion: number | null = null;
    let note: string | null = null;
    if (cmd.kind === 'dinner') {
      const old = row.slots.find((slot) => slot.dayOffset === cmd.offset);
      if (cmd.input?.kind === 'recipe') {
        recipeId = cmd.input.recipeId;
        if (old?.recipeId === recipeId) {
          // The existing selection can remain pinned even if archived; recipe
          // edits update the pinned version in their own transaction.
          await client.query('COMMIT');
          return toWeek(householdId, monday, row);
        }
        const result = await client.query<{ current_version: number }>(
          'SELECT current_version FROM recipes WHERE household_id=$1 AND id=$2 AND archived_at IS NULL',
          [householdId, recipeId],
        );
        recipeVersion = result.rows[0]?.current_version ?? null;
        if (recipeVersion === null)
          throw new WeekError(
            404,
            'NOT_FOUND',
            'Recipe not found or no longer available.',
          );
      } else {
        note = cmd.input?.text ?? null;
        if (!old?.recipeId && (old?.note ?? null) === note) {
          await client.query('COMMIT');
          return toWeek(householdId, monday, row);
        }
      }
    }
    let planId = row.id;
    if (planId === null) {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO week_plans(household_id,week_start,time_zone,editable_until,finalized_at)
           SELECT h.id,$2::date,h.time_zone,(($2::date + 7)::timestamp AT TIME ZONE h.time_zone),
             CASE WHEN $3::boolean THEN statement_timestamp() ELSE NULL END
           FROM household h WHERE h.id=$1
            AND statement_timestamp() < (($2::date + 7)::timestamp AT TIME ZONE h.time_zone)
           RETURNING id`,
        [householdId, monday, cmd.kind === 'finalize'],
      );
      planId = inserted.rows[0]?.id ?? null;
      if (!planId)
        throw new WeekError(
          409,
          'WEEK_READ_ONLY',
          'This week is historical and cannot be changed.',
        );
    } else {
      const updated = await client.query(
        `UPDATE week_plans SET revision=revision+1,
             finalized_at=CASE WHEN $3::boolean THEN statement_timestamp() ELSE finalized_at END
           WHERE household_id=$1 AND id=$2 AND statement_timestamp() < editable_until`,
        [householdId, planId, cmd.kind === 'finalize'],
      );
      if (!updated.rowCount)
        throw new WeekError(
          409,
          'WEEK_READ_ONLY',
          'This week is historical and cannot be changed.',
        );
    }
    if (cmd.kind === 'dinner') {
      // Keep the stable slot ID across clear/replace so unchanged contributions can be tracked.
      await client.query(
        `INSERT INTO plan_slots(household_id,plan_id,day_offset,recipe_id,recipe_version,note)
           VALUES($1,$2,$3,$4,$5,$6)
           ON CONFLICT(household_id,plan_id,day_offset)
           DO UPDATE SET recipe_id=EXCLUDED.recipe_id,recipe_version=EXCLUDED.recipe_version,note=EXCLUDED.note`,
        [householdId, planId, cmd.offset, recipeId, recipeVersion, note],
      );
    }
    if (row.finalized || cmd.kind === 'finalize')
      await reconcileShoppingList(client, householdId, planId);
    const week = await getWeek(client, householdId, monday);
    await client.query('COMMIT');
    return week;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function saveDinner(
  pool: Pool,
  member: Membership,
  monday: string,
  day: string,
  ifMatch: string | null,
  input: DinnerInput | null,
) {
  return changeWeek(pool, member, monday, ifMatch, {
    kind: 'dinner',
    offset: parseDayOffset(monday, day),
    input,
  });
}

export function finalizeWeek(
  pool: Pool,
  member: Membership,
  monday: string,
  ifMatch: string | null,
) {
  return changeWeek(pool, member, monday, ifMatch, { kind: 'finalize' });
}
