import type { Pool } from 'pg';
import type { AppAuth } from './auth';

/** Run only from the explicit migration command, never in a request. */
export async function createHouseholdSchema(pool: Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS household (
      id text PRIMARY KEY,
      name text NOT NULL,
      time_zone text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS household_person (
      id text PRIMARY KEY,
      display_name text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS identity_link (
      auth_user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      person_id text NOT NULL REFERENCES household_person(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS household_member (
      household_id text NOT NULL REFERENCES household(id) ON DELETE CASCADE,
      person_id text NOT NULL UNIQUE REFERENCES household_person(id) ON DELETE CASCADE,
      seat integer NOT NULL CHECK (seat IN (1, 2)),
      revoked_at timestamptz,
      PRIMARY KEY (household_id, person_id),
      UNIQUE (household_id, seat)
    );
  `);
}

/** Always check both the database-backed session and current membership. */
export async function getAuthorizedHousehold(
  auth: AppAuth,
  pool: Pool,
  headers: Headers,
) {
  const session = await auth.api.getSession({ headers });
  if (!session) return null;
  const result = await pool.query<{
    householdId: string;
    personId: string;
    displayName: string;
  }>(
    `SELECT h.id AS "householdId", p.id AS "personId", p.display_name AS "displayName"
       FROM identity_link i JOIN household_person p ON p.id = i.person_id
       JOIN household_member m ON m.person_id = p.id
       JOIN household h ON h.id = m.household_id
      WHERE i.auth_user_id = $1 AND m.revoked_at IS NULL`,
    [session.user.id],
  );
  return result.rows[0] ?? null;
}
