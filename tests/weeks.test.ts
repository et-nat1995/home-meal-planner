import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pool } from 'pg';
import {
  getWeek,
  parseDinner,
  saveDinner,
  WeekError,
} from '../src/server/weeks';

const neverQuery = {
  query() {
    assert.fail('Invalid dates must be rejected before calling PostgreSQL');
  },
} as unknown as Pool;
const member = { householdId: 'house-1', personId: 'person-1' };

test('week dates must be real calendar Mondays', async () => {
  for (const invalid of [
    '2026-02-30',
    '2026-12-08',
    '2026-2-02',
    '0000-01-03',
  ]) {
    await assert.rejects(
      getWeek(neverQuery, member.householdId, invalid),
      (error) => error instanceof WeekError && error.status === 422,
    );
  }
});

test('only Monday through Thursday in the addressed week are editable', () => {
  for (const invalid of ['2026-12-06', '2026-12-11', '2026-12-14']) {
    assert.throws(
      () => saveDinner(neverQuery, member, '2026-12-07', invalid, null, null),
      (error) => error instanceof WeekError && error.status === 422,
    );
  }
});

test('dinner input is discriminated and requires a bounded note or UUID', () => {
  assert.deepEqual(parseDinner({ kind: 'note', text: '  Leftovers  ' }), {
    kind: 'note',
    text: 'Leftovers',
  });
  const uuid = '11111111-2222-3333-4444-AAAAAAAAAAAA';
  assert.deepEqual(parseDinner({ kind: 'recipe', recipeId: uuid }), {
    kind: 'recipe',
    recipeId: uuid.toLowerCase(),
  });
  for (const bad of [
    { kind: 'recipe', recipeId: 'sample' },
    { kind: 'note', text: '   ' },
    { kind: 'note', text: 'x'.repeat(251) },
    { kind: 'note', text: 'null\0byte' },
    {},
  ]) {
    assert.throws(
      () => parseDinner(bad),
      (error) => error instanceof WeekError && error.status === 422,
    );
  }
});
