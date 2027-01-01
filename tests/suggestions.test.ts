import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pool } from 'pg';
import {
  fillDraftSuggestions,
  selectDinnerSuggestions,
} from '../src/server/suggestions';
import { WeekError } from '../src/server/weeks';

test('selects distinct recipe suggestions only for untouched Mon–Thu slots', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id, version: 1 }));
  const occupied = [
    { dayOffset: 0, recipeId: null }, // a deliberate clear or note
    { dayOffset: 2, recipeId: b.id },
  ];
  const picks = selectDinnerSuggestions('2026-12-07', occupied, [a, b, c]);
  assert.deepEqual(
    picks.map((pick) => pick.dayOffset),
    [1, 3],
  );
  assert.deepEqual(
    new Set(picks.map((pick) => pick.recipe.id)),
    new Set([a.id, c.id]),
  );
});

test('keeps slots open if there are not enough distinct eligible recipes', () => {
  const a = { id: 'a', version: 2 };
  assert.deepEqual(selectDinnerSuggestions('2026-12-07', [], [a, a]), [
    { dayOffset: 0, recipe: a },
  ]);
  assert.deepEqual(selectDinnerSuggestions('2026-12-07', [], []), []);
});

test('is deterministic regardless of candidate ordering', () => {
  const eligible = Array.from({ length: 9 }, (_, index) => ({
    id: 'recipe-' + index,
    version: 1,
  }));
  assert.deepEqual(
    selectDinnerSuggestions('2026-12-07', [], eligible),
    selectDinnerSuggestions('2026-12-07', [], [...eligible].reverse()),
  );
});

test('rejects invalid Monday before acquiring a database connection', async () => {
  const neverConnect = {
    connect() {
      assert.fail('Invalid dates must be rejected before connecting.');
    },
  } as unknown as Pool;
  const member = { householdId: 'household-1', personId: 'person-1' };
  await assert.rejects(
    fillDraftSuggestions(neverConnect, member, '2026-12-08', null),
    (error) => error instanceof WeekError && error.status === 422,
  );
});

test('prioritizes recorded likes over unknown, without treating unknown as dislike', () => {
  const eligible = [
    { id: 'unknown', version: 1, adult: null, kids: null },
    { id: 'disliked', version: 1, adult: 2, kids: false },
    { id: 'liked', version: 1, adult: 5, kids: true },
  ];
  const suggestions = selectDinnerSuggestions('2026-12-28', [], eligible);
  assert.deepEqual(
    suggestions.map((pick) => pick.recipe.id),
    ['liked', 'unknown', 'disliked'],
  );
});

test('a recent favorite waits behind unrated recipes but not disliked ones', () => {
  const eligible = [
    { id: 'recent', version: 1, adult: 5, kids: true, recent: true },
    { id: 'unknown', version: 1 },
    { id: 'disliked', version: 1, adult: 1, kids: false },
  ];
  assert.deepEqual(
    selectDinnerSuggestions('2026-12-28', [], eligible).map(
      (pick) => pick.recipe.id,
    ),
    ['unknown', 'recent', 'disliked'],
  );
});
