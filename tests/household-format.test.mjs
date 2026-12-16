import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  moveWeek,
  readAmount,
  showAmount,
} from '../src/features/household/format.mjs';

test('moves a week by calendar dates across year boundaries', () => {
  assert.equal(moveWeek('2026-12-28', 1), '2027-01-04');
  assert.equal(moveWeek('2026-03-09', -1), '2026-03-02');
});

test('preserves exact fractions and distinguishes blank input from zero', () => {
  assert.deepEqual(readAmount('1 1/2'), { numerator: '3', denominator: '2' });
  assert.deepEqual(readAmount('1.25'), { numerator: '5', denominator: '4' });
  assert.deepEqual(readAmount('0'), { numerator: '0', denominator: '1' });
  assert.equal(readAmount(''), null);
  for (const value of ['to taste', '1/0', '-1', '1 4/3'])
    assert.throws(() => readAmount(value));
  assert.equal(showAmount({ numerator: '3', denominator: '2' }), '1 1/2');
  assert.equal(showAmount(null), 'As needed');
});
