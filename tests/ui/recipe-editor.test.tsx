import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import type { RecipeForm } from '../../src/features/household/recipes';
import type { RecipeResponse } from '../../src/features/household/wire';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost',
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  FormData: dom.window.FormData,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
});

test('after a conflict, a line the other person removed is saved as a new line', async () => {
  const { render, cleanup, screen } = await import('@testing-library/react');
  const { default: userEvent } = await import('@testing-library/user-event');
  const { RecipeEditor } = await import('../../src/features/household/recipes');
  const flour = { id: 'line-flour', rawText: '2 cups flour' };
  const milk = { id: 'line-milk', rawText: '1 cup milk' };
  const saved = (
    etag: string,
    ingredients: RecipeResponse['recipe']['ingredients'],
  ): RecipeResponse => ({
    etag,
    recipe: {
      id: 'recipe',
      title: 'Bread',
      notes: null,
      archived: false,
      yieldText: null,
      tags: [],
      sourceUrl: null,
      sourceDescription: null,
      ingredients,
      steps: ['Mix'],
    },
  });
  const sent: RecipeForm[] = [];
  const editor = (current: RecipeResponse) => (
    <RecipeEditor
      current={current}
      busy={false}
      onSave={(form) => sent.push(form)}
      onCancel={() => {}}
    />
  );
  const view = render(editor(saved('"1"', [flour, milk])));
  try {
    view.rerender(editor(saved('"2"', [flour])));
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Save recipe' }));
    assert.deepEqual(
      sent[0].ingredients.map(({ id, rawText }) => [id, rawText]),
      [
        ['line-flour', '2 cups flour'],
        [undefined, '1 cup milk'],
      ],
    );
  } finally {
    cleanup();
  }
});
