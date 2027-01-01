import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { getMigrations } from 'better-auth/db/migration';
import { createAuth } from '../../src/server/auth';
import { provisionMember } from '../../src/server/provision-member';
import {
  createHouseholdSchema,
  getAuthorizedHousehold,
} from '../../src/server/household';

const url = process.env.TEST_DATABASE_URL;
if (!url)
  throw new Error(
    'TEST_DATABASE_URL must point to a disposable PostgreSQL database',
  );

test('only an active household member with a valid session has access', async () => {
  const pool = new Pool({ connectionString: url });
  const bootstrap = createAuth(pool, { allowSignUp: true });
  const auth = createAuth(pool);
  try {
    const migrations = await getMigrations(bootstrap.options);
    await migrations.runMigrations();
    await createHouseholdSchema(pool);
    const created = await bootstrap.api.signUpEmail({
      body: {
        name: 'Test member',
        email: 'member@example.test',
        password: 'test-password-1234',
      },
    });
    await bootstrap.api.signUpEmail({
      body: {
        name: 'Outsider',
        email: 'outsider@example.test',
        password: 'test-password-5678',
      },
    });
    await pool.query(
      'INSERT INTO household (id, name, time_zone) VALUES ($1, $2, $3)',
      ['h1', 'Test home', 'America/Phoenix'],
    );
    await pool.query(
      'INSERT INTO household_person (id, display_name) VALUES ($1, $2)',
      ['p1', 'Member'],
    );
    await pool.query(
      'INSERT INTO identity_link (auth_user_id, person_id) VALUES ($1, $2)',
      [created.user.id, 'p1'],
    );
    await pool.query(
      'INSERT INTO household_member (household_id, person_id, seat) VALUES ($1, $2, $3)',
      ['h1', 'p1', 1],
    );
    const member = await auth.api.signInEmail({
      body: { email: 'member@example.test', password: 'test-password-1234' },
      returnHeaders: true,
    });
    const outsider = await auth.api.signInEmail({
      body: { email: 'outsider@example.test', password: 'test-password-5678' },
      returnHeaders: true,
    });
    const cookie = (headers: Headers) =>
      new Headers({ cookie: headers.get('set-cookie')!.split(';')[0] });
    assert.equal(await getAuthorizedHousehold(auth, pool, new Headers()), null);
    assert.equal(
      await getAuthorizedHousehold(auth, pool, cookie(outsider.headers)),
      null,
    );
    assert.equal(
      (await getAuthorizedHousehold(auth, pool, cookie(member.headers)))
        ?.householdId,
      'h1',
    );
    await pool.query(
      'UPDATE household_member SET revoked_at = now() WHERE person_id = $1',
      ['p1'],
    );
    assert.equal(
      await getAuthorizedHousehold(auth, pool, cookie(member.headers)),
      null,
    );
    const signUpResponse = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          name: 'Uninvited',
          email: 'new@example.test',
          password: 'test-password-1234',
        }),
      }),
    );
    assert.equal(signUpResponse.status, 400);
    assert.equal(
      (
        await pool.query('SELECT id FROM "user" WHERE email = $1', [
          'new@example.test',
        ])
      ).rowCount,
      0,
    );
    await assert.rejects(
      auth.api.signInEmail({
        body: { email: 'member@example.test', password: 'incorrect-password' },
      }),
    );
    await assert.rejects(
      auth.api.signUpEmail({
        body: {
          name: 'Uninvited',
          email: 'new@example.test',
          password: 'test-password-1234',
        },
      }),
    );
    const input = {
      displayName: 'Second member',
      email: 'second@example.test',
      password: 'another-test-password',
      householdName: 'Test home',
      timeZone: 'America/Phoenix',
    };
    await provisionMember(pool, bootstrap, input);
    const second = await auth.api.signInEmail({
      body: { email: input.email, password: input.password },
      returnHeaders: true,
    });
    assert.equal(
      (await getAuthorizedHousehold(auth, pool, cookie(second.headers)))
        ?.householdId,
      'h1',
    );
    await assert.rejects(
      provisionMember(pool, bootstrap, {
        ...input,
        email: 'third@example.test',
      }),
      /Both household seats/,
    );
    const guesses = [];
    for (let guess = 1; guess <= 5; guess++) {
      const response = await auth.handler(
        new Request('http://localhost:3000/api/auth/sign-in/email', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:3000',
            'x-forwarded-for': '10.0.0.' + guess,
          },
          body: JSON.stringify({
            email: input.email,
            password: 'wrong-password-' + guess,
          }),
        }),
      );
      guesses.push(response.status);
    }
    assert.deepEqual(
      guesses,
      [401, 401, 401, 429, 429],
      'a faked address must not reset the sign-in limit',
    );
  } finally {
    await pool.end();
  }
});
