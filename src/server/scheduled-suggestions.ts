import type { Pool } from 'pg';
import { addToDraft, withSuggestionHouseholdLock } from './suggestions';
import { getWeek } from './weeks';

export type SchedulerResult =
  | { status: 'not-due' }
  | { status: 'already-complete'; weekStart: string }
  | {
      status: 'succeeded' | 'skipped' | 'failed';
      weekStart: string;
      detail: string;
    };

/** Sunday noon opens a new target; Monday–Saturday can catch it up. */
export function dueDraftMonday(localDate: string, localHour: number) {
  const date = new Date(localDate + 'T00:00:00.000Z');
  const day = date.getUTCDay();
  if (day === 0 && localHour < 12) return null;
  date.setUTCDate(date.getUTCDate() + (day === 0 ? 1 : 1 - day));
  return date.toISOString().slice(0, 10);
}

/** Operator-only. Never called by a public route or on page load. */
export async function runDueDraft(
  pool: Pool,
  householdId: string,
): Promise<SchedulerResult> {
  return withSuggestionHouseholdLock(pool, householdId, async (client) => {
    const eligible = await client.query(
      `SELECT person_id FROM household_member
        WHERE household_id=$1 AND revoked_at IS NULL LIMIT 1 FOR SHARE`,
      [householdId],
    );
    if (!eligible.rowCount) return { status: 'not-due' };

    // Database time, sampled only after acquiring the same lock used by edits.
    const { rows } = await client.query<{ date: string; hour: number }>(
      `SELECT to_char(local.at,'YYYY-MM-DD') AS date, extract(hour FROM local.at)::int AS hour
         FROM household
         CROSS JOIN LATERAL (SELECT statement_timestamp() AT TIME ZONE time_zone AS at) local
        WHERE id=$1`,
      [householdId],
    );
    const weekStart = dueDraftMonday(rows[0].date, rows[0].hour);
    if (!weekStart) return { status: 'not-due' };

    const attempt = await client.query(
      `INSERT INTO draft_generation_jobs(household_id,week_start,status,attempts,last_attempt_at)
       VALUES($1,$2::date,'running',1,statement_timestamp())
       ON CONFLICT(household_id,week_start) DO UPDATE SET
         status='running', attempts=draft_generation_jobs.attempts+1,
         last_attempt_at=statement_timestamp(), completed_at=NULL, detail=NULL
       WHERE draft_generation_jobs.status IN ('running','failed')
       RETURNING week_start`,
      [householdId, weekStart],
    );
    if (!attempt.rowCount) return { status: 'already-complete', weekStart };

    // A failed calculation rolls back its plan changes, not the job outcome.
    await client.query('SAVEPOINT generate_draft');
    let status: 'succeeded' | 'skipped' | 'failed';
    let detail: string;
    try {
      const week = await getWeek(client, householdId, weekStart);
      const filled = await addToDraft(client, householdId, week);
      if (week.mode !== 'draft') {
        status = 'skipped';
        detail = 'Week is finalized or historical.';
      } else if (filled === 0) {
        status = 'skipped';
        detail = 'No eligible recipes or untouched dinner slots.';
      } else {
        status = 'succeeded';
        detail = 'Filled ' + filled + ' untouched dinner slot(s).';
      }
    } catch (error) {
      console.error(
        'Scheduled meal draft generation failed for ' + weekStart,
        error,
      );
      await client.query('ROLLBACK TO SAVEPOINT generate_draft');
      status = 'failed';
      // Never store recipe contents or raw database errors in job logs.
      detail =
        'Automatic draft generation failed; manual planning is still available.';
    }
    await client.query('RELEASE SAVEPOINT generate_draft');
    await client.query(
      `UPDATE draft_generation_jobs
          SET status=$3,detail=$4,completed_at=statement_timestamp()
        WHERE household_id=$1 AND week_start=$2::date`,
      [householdId, weekStart, status, detail],
    );
    return { status, weekStart, detail };
  });
}
