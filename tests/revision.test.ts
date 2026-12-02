import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireRevision, revisionTag } from '../src/contracts/revision';

test('requires one strong revision tag', () => {
  const current = revisionTag('plan', 'weekly_id', 3);
  assert.deepEqual(requireRevision(null, current), {
    ok: false,
    status: 428,
    code: 'PRECONDITION_REQUIRED',
  });
  for (const bad of ['*', '3', '', 'W/"plan-3"', '"plan-x-3","plan-x-2"']) {
    assert.deepEqual(requireRevision(bad, current), {
      ok: false,
      status: 400,
      code: 'INVALID_REQUEST',
    });
  }
  assert.deepEqual(requireRevision(` ${current} `, current), { ok: true });
});

test('rejects stale tags and tags for a different aggregate or scope', () => {
  const current = revisionTag('plan', 'weekly-id', 3);
  for (const other of [
    revisionTag('plan', 'weekly-id', 2),
    revisionTag('plan', 'another-week', 3),
    revisionTag('list', 'weekly-id', 3),
  ]) {
    assert.deepEqual(requireRevision(other, current), {
      ok: false,
      status: 412,
      code: 'STALE_REVISION',
      currentETag: current,
    });
  }
});

test('virtual weeks have distinct, stable tags and invalid input is rejected', () => {
  const initial = revisionTag('plan', 'household-2026-12-07', 0);
  assert.notEqual(initial, revisionTag('plan', 'household-2026-12-14', 0));
  assert.throws(() => revisionTag('plan', 'bad"tag', 1), TypeError);
  assert.throws(() => revisionTag('plan', 'good', -1), TypeError);
});
