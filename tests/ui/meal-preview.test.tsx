import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost',
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
});

test('a family can change a sample dinner, finalize, and see its shopping contributions', async () => {
  const React = await import('react');
  const { render, screen, cleanup, within } =
    await import('@testing-library/react');
  const { default: userEvent } = await import('@testing-library/user-event');
  const { MealPreview } =
    await import('../../src/features/preview/meal-preview');

  const user = userEvent.setup();
  render(React.createElement(MealPreview));
  try {
    await user.selectOptions(
      screen.getByLabelText('Choose dinner for Wednesday'),
      'lemon',
    );
    await user.click(
      screen.getByRole('button', { name: /finalize & see list/i }),
    );
    assert.ok(screen.getByText('● Finalized sample'));
    const garlic = screen.getByText('garlic').closest('label');
    assert.ok(garlic);
    assert.ok(within(garlic).getByText('8 cloves'));
    assert.ok(within(garlic).getByText('For Monday & Tuesday & Wednesday'));
    await user.click(within(garlic).getByRole('checkbox'));
    assert.equal(
      (within(garlic).getByRole('checkbox') as HTMLInputElement).checked,
      true,
    );
    await user.click(screen.getByRole('button', { name: /weekly plan/i }));
    await user.selectOptions(
      screen.getByLabelText('Choose dinner for Wednesday'),
      '',
    );
    await user.click(screen.getByRole('button', { name: /shopping list/i }));
    assert.ok(screen.getByText('● Draft preview'));
    assert.equal(
      screen.getByText('garlic').closest('label')!.querySelector('input')!
        .checked,
      false,
    );
  } finally {
    cleanup();
  }
});
