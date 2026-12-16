import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseManualRecipe } from '../src/server/recipes';

test('manual recipes normalize equivalent ingredient names without rewriting user text', () => {
  const decomposed = 'Cafe\u0301';
  const original = `2 cups ${decomposed}`;
  const recipe = parseManualRecipe({
    title: 'Fixture coffee',
    steps: ['Brew.'],
    ingredients: [
      { ingredientName: `  ${decomposed}  `, rawText: original },
      { ingredientName: 'Café', rawText: 'Café' },
    ],
  });
  assert.ok(recipe);
  assert.equal(recipe.ingredients[0].ingredientName, 'Café');
  assert.equal(recipe.ingredients[1].ingredientName, 'Café');
  assert.equal(recipe.ingredients[0].rawText, original);
});
