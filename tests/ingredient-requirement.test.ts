import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  normalizeRequirement,
  readableVolume,
} from '../src/server/ingredient-requirement';

function raw(rawText: string) {
  return normalizeRequirement({
    rawText,
    name: null,
    amount: null,
    unitCode: null,
    originalUnit: null,
  });
}

test('recognizes reliable equivalent recipe units and exact fractional amounts', () => {
  const structured = normalizeRequirement({
    rawText: '1 cup Flour',
    name: ' FLOUR ',
    amount: { numerator: '1', denominator: '1' },
    unitCode: 'cup',
    originalUnit: null,
  });
  const freeForm = raw('8 tablespoons flour');
  assert.equal(structured?.key, freeForm?.key);
  assert.deepEqual(freeForm?.amount, { numerator: '1', denominator: '2' });
  assert.deepEqual(raw('1 ½ cups flour')?.amount, {
    numerator: '3',
    denominator: '2',
  });
  assert.deepEqual(raw('1.25 kilograms potatoes')?.amount, {
    numerator: '1250',
    denominator: '1',
  });
  assert.notEqual(raw('1 cup flour')?.key, raw('60 grams flour')?.key);
  assert.equal(
    raw('2 lbs chicken thighs')?.key,
    raw('1 pound chicken thigh')?.key,
  );
  assert.deepEqual(raw('1 pound chicken thigh')?.amount, {
    numerator: '1',
    denominator: '1',
  });
  assert.notEqual(
    raw('2 lbs chicken thighs')?.key,
    raw('1 kg chicken thighs')?.key,
  );
  assert.equal(raw('8 oz chicken thighs'), null);
});

test('only recognized count names get equivalent singular and plural identity', () => {
  assert.equal(raw('2 eggs')?.key, raw('1 egg')?.key);
  assert.equal(raw('2 cloves of garlic')?.key, raw('1 garlic clove')?.key);
  assert.equal(raw('2 red onions')?.key, raw('1 red onion, chopped')?.key);
  assert.notEqual(raw('2 red onions')?.key, raw('1 onion')?.key);
  assert.notEqual(raw('1 cup onion')?.key, raw('1 cup onion powder')?.key);
  assert.notEqual(raw('2 eggs')?.key, raw('2 large eggs')?.key);
});

test('does not guess ambiguous quantities, packages, ingredients, or units', () => {
  for (const line of [
    '1–2 eggs',
    '1 to 2 eggs',
    '1 / 2–1 cup flour',
    '1 package eggs',
    '2 packs eggs',
    '2 bunches scallions',
    '1 oz of milk',
    'flour to taste',
    '1 cup rice or barley',
    '1 cup flour, plus more to taste',
    '1 (14 oz) can tomatoes',
    'about 2 eggs',
    '1 000 eggs',
    '1 tsp/2 tbsp sugar',
  ])
    assert.equal(raw(line), null, line);
  assert.equal(
    normalizeRequirement({
      rawText: '2 cups flour',
      name: 'Sugar',
      amount: { numerator: '2', denominator: '1' },
      unitCode: null,
      originalUnit: null,
    }),
    null,
    'partial structure must not borrow a contradictory raw ingredient',
  );
});

test('small volumes are shown in spoons', () => {
  for (const [line, expected] of [
    ['1 tsp salt', '1/1 tsp'],
    ['1/2 tsp cumin', '1/2 tsp'],
    ['4 tsp sugar', '4/1 tsp'],
    ['2 tbsp oil', '2/1 tbsp'],
    ['1 1/2 tbsp oil', '3/2 tbsp'],
    ['4 tbsp oil', '1/4 cup'],
    ['2 cups milk', '2/1 cup'],
    ['100 g flour', '100/1 g'],
  ]) {
    const parsed = raw(line)!;
    const { amount, unit } = readableVolume(parsed.amount, parsed.unit);
    assert.equal(
      `${amount.numerator}/${amount.denominator} ${unit}`,
      expected,
      line,
    );
  }
});
