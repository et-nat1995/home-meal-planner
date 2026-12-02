import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarForWeek } from '../src/server/calendar';

// Date fixtures independently checked against Hebcal’s published holiday
// calendars: https://www.hebcal.com/holidays/5787 and its Israel equivalent.
const labels = (monday: string, date: string, scheme?: 'israel' | 'diaspora') =>
  calendarForWeek(monday, scheme).byDate[date].map(({ label }) => label);

test('Friday and Saturday preserve overlapping Shabbat and Rosh Hashanah', () => {
  assert.deepEqual(labels('2026-09-07', '2026-09-11'), [
    'Shabbat begins',
    'Rosh Hashanah begins',
  ]);
  assert.deepEqual(labels('2026-09-07', '2026-09-12'), [
    'Shabbat',
    'Rosh Hashanah (day 1)',
  ]);
  assert.deepEqual(labels('2026-09-07', '2026-09-13'), [
    'Rosh Hashanah (day 2)',
  ]);
});

test('Sunday anticipates next Monday’s Yom Kippur without location times', () => {
  assert.deepEqual(labels('2026-09-14', '2026-09-20'), ['Yom Kippur begins']);
  assert.deepEqual(labels('2026-09-21', '2026-09-21'), ['Yom Kippur']);
  assert.equal(calendarForWeek('2026-09-21').scheme, 'diaspora');
});

test('Simchat Torah overlaps Shabbat and Shemini Atzeret in Israel, not diaspora', () => {
  assert.deepEqual(labels('2026-09-28', '2026-10-03', 'israel'), [
    'Shabbat',
    'Shemini Atzeret',
    'Simchat Torah',
  ]);
  assert.deepEqual(labels('2026-09-28', '2026-10-03', 'diaspora'), [
    'Shabbat',
    'Shemini Atzeret',
    'Simchat Torah begins',
  ]);
  assert.deepEqual(labels('2026-09-28', '2026-10-04', 'diaspora'), [
    'Simchat Torah',
  ]);
  assert.deepEqual(labels('2026-09-28', '2026-10-04', 'israel'), []);
});

test('displays Pesach and Shavuot for their region-specific duration', () => {
  assert.deepEqual(labels('2027-04-19', '2027-04-21'), ['Pesach begins']);
  assert.deepEqual(labels('2027-04-26', '2027-04-29'), ['Pesach (day 8)']);
  assert.deepEqual(labels('2027-04-26', '2027-04-29', 'israel'), []);
  assert.deepEqual(labels('2027-06-07', '2027-06-12'), [
    'Shabbat',
    'Shavuot (day 2)',
  ]);
  assert.deepEqual(labels('2027-06-07', '2027-06-12', 'israel'), ['Shabbat']);
});

test('eight days of Hanukkah cross a Hebrew month boundary; Purim uses Adar II in a leap year', () => {
  assert.deepEqual(labels('2026-11-30', '2026-12-04'), [
    'Shabbat begins',
    'Hanukkah begins',
  ]);
  assert.deepEqual(labels('2026-12-07', '2026-12-12'), [
    'Shabbat',
    'Hanukkah (day 8)',
  ]);
  assert.deepEqual(labels('2026-12-07', '2026-12-13'), []);
  assert.deepEqual(labels('2027-03-22', '2027-03-22'), ['Purim begins']);
  assert.deepEqual(labels('2027-03-22', '2027-03-23'), ['Purim']);
  assert.deepEqual(labels('2024-02-19', '2024-02-23'), ['Shabbat begins']);
});

test('calendar failure is explicit and does not erase deterministic Shabbat labels', () => {
  const result = calendarForWeek('2026-09-07', 'israel', () => {
    throw new Error('Missing Hebrew calendar support');
  });
  assert.equal(result.status, 'unavailable');
  assert.equal(result.scheme, 'israel');
  assert.deepEqual(
    result.byDate['2026-09-11'].map(({ label }) => label),
    ['Shabbat begins'],
  );
  assert.deepEqual(
    result.byDate['2026-09-12'].map(({ label }) => label),
    ['Shabbat'],
  );
});
