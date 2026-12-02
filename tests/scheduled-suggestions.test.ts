import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueDraftMonday } from '../src/server/scheduled-suggestions';

test('Sunday becomes due at local noon for the coming Monday only', () => {
  assert.equal(dueDraftMonday('2026-12-06', 11), null);
  assert.equal(dueDraftMonday('2026-12-06', 12), '2026-12-07');
  assert.equal(dueDraftMonday('2026-12-06', 23), '2026-12-07');
});

test('catch-up stays inside the target Monday through Saturday', () => {
  assert.equal(dueDraftMonday('2026-12-07', 0), '2026-12-07');
  assert.equal(dueDraftMonday('2026-12-12', 23), '2026-12-07');
  assert.equal(dueDraftMonday('2026-12-13', 0), null);
  assert.equal(dueDraftMonday('2026-12-13', 12), '2026-12-14');
});

test('a Sunday near month and year boundaries resolves the next local Monday', () => {
  assert.equal(dueDraftMonday('2026-11-29', 12), '2026-11-30');
  assert.equal(dueDraftMonday('2027-01-02', 0), '2026-12-28');
  assert.equal(dueDraftMonday('2027-01-03', 12), '2027-01-04');
});
