import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { AppAuth } from './auth';

type ProvisionMemberInput = {
  displayName: string;
  email: string;
  password: string;
  householdName: string;
  timeZone: string;
};

/** This is an operator-only operation. Do not expose it through a web route. */
export async function provisionMember(
  pool: Pool,
  bootstrapAuth: AppAuth,
  input: ProvisionMemberInput,
) {
  const displayName = input.displayName.trim();
  const email = input.email.trim().toLowerCase();
  const householdName = input.householdName.trim();
  if (
    !displayName ||
    displayName.length > 100 ||
    !householdName ||
    householdName.length > 100
  )
    throw new Error('Names must contain 1–100 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    throw new Error('Enter a valid email address.');
  if (input.password.length < 12 || input.password.length > 128)
    throw new Error('Password must contain 12–128 characters.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: input.timeZone });
  } catch {
    throw new Error('Enter a valid IANA time zone.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serializes concurrent local provisioning, including initial household creation.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('meal-planner-provision'))",
    );
    const households = await client.query<{ id: string }>(
      'SELECT id FROM household LIMIT 2',
    );
    if (households.rowCount && households.rowCount > 1)
      throw new Error(
        'More than one household exists; use a dedicated administration procedure.',
      );
    const householdId = households.rows[0]?.id ?? randomUUID();
    if (households.rowCount === 0)
      await client.query(
        'INSERT INTO household (id, name, time_zone) VALUES ($1, $2, $3)',
        [householdId, householdName, input.timeZone],
      );
    const seats = await client.query<{ seat: number }>(
      'SELECT seat FROM household_member WHERE household_id = $1',
      [householdId],
    );
    const seat = [1, 2].find(
      (candidate) => !seats.rows.some((row) => row.seat === candidate),
    );
    if (!seat) throw new Error('Both household seats are already provisioned.');
    const existing = await client.query(
      'SELECT 1 FROM "user" WHERE lower(email) = $1',
      [email],
    );
    if (existing.rowCount)
      throw new Error('An account already uses that email address.');

    const account = await bootstrapAuth.api.signUpEmail({
      body: { name: displayName, email, password: input.password },
    });
    const createdUserId = account.user.id;
    const personId = randomUUID();
    await client.query(
      'INSERT INTO household_person (id, display_name) VALUES ($1, $2)',
      [personId, displayName],
    );
    await client.query(
      'INSERT INTO identity_link (auth_user_id, person_id) VALUES ($1, $2)',
      [createdUserId, personId],
    );
    await client.query(
      'INSERT INTO household_member (household_id, person_id, seat) VALUES ($1, $2, $3)',
      [householdId, personId, seat],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
