import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShoppingList } from '../src/lib/shopping.mjs';

test('combines matching quantities and keeps different units and ingredients separate', () => {
  const result = buildShoppingList([
    {
      meal: 'Monday',
      ingredients: [
        { name: 'flour', amount: 1, unit: 'cup' },
        { name: 'onion', amount: 2, unit: '' },
      ],
    },
    {
      meal: 'Tuesday',
      ingredients: [
        { name: 'Flour', amount: 0.5, unit: 'cup' },
        { name: 'flour', amount: 100, unit: 'g' },
        { name: 'onion powder', amount: 1, unit: 'tsp' },
      ],
    },
  ]);
  assert.equal(
    result.find((i) => i.name === 'flour' && i.unit === 'cup').amount,
    1.5,
  );
  assert.deepEqual(
    result.find((i) => i.name === 'flour' && i.unit === 'cup').meals,
    ['Monday', 'Tuesday'],
  );
  assert.equal(result.length, 4);
});

test('keeps unspecified quantities as separate unresolved entries', () => {
  const result = buildShoppingList([
    {
      meal: 'Monday',
      ingredients: [
        { name: 'salt', amount: null, unit: '' },
        { name: 'salt', amount: null, unit: '' },
      ],
    },
  ]);
  assert.equal(result.length, 2);
  assert.ok(result.every((item) => item.amount === null));
});
