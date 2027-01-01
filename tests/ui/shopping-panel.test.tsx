import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import type { ShoppingItem } from '../../src/features/household/wire';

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

test('shopping puts changed decisions into readable review context, never an active check', async () => {
  const React = await import('react');
  const { render, cleanup, screen, within } =
    await import('@testing-library/react');
  const { default: userEvent } = await import('@testing-library/user-event');
  const { ShoppingPanel } =
    await import('../../src/features/household/shopping');
  const decisions = {
    purchased: false,
    onHand: false,
    excluded: false,
    overrideAmount: null,
    overrideCategory: null,
  };
  const item: ShoppingItem = {
    id: 'flour-id',
    kind: 'calculated',
    label: 'flour',
    category: 'carb',
    amount: { numerator: '2', denominator: '1' },
    unit: 'cup',
    decisions,
    sources: [{ rawText: '2 cups flour', recipeTitle: 'Bread', dayOffset: 1 }],
    review: {
      id: 'review-id',
      contexts: [
        {
          predecessorItemId: 'flour-id',
          sourceListRevision: 4,
          snapshot: {
            label: 'flour',
            amount: { numerator: '1', denominator: '1' },
            unit: 'cup',
            decisions: { ...decisions, purchased: true },
            sources: [],
          },
        },
      ],
    },
  };
  const calls: unknown[][] = [];
  render(
    React.createElement(ShoppingPanel, {
      busy: false,
      result: {
        mode: 'finalized',
        list: {
          id: 'list-id',
          revision: '"list-id-5"',
          items: [item],
          removedReviews: [],
        },
      },
      send: async (...args) => {
        calls.push(args);
        return true;
      },
    }),
  );
  try {
    const grains = screen.getByRole('region', { name: 'Grains / starch' });
    const purchased = within(grains).getByRole('checkbox', {
      name: 'Purchased flour',
    }) as HTMLInputElement;
    assert.equal(purchased.checked, false);
    assert.equal(purchased.disabled, true);
    assert.ok(within(grains).getByText(/previously purchased/i));
    assert.ok(within(grains).getByText(/Tuesday.*Bread.*2 cups flour/));
    await userEvent
      .setup()
      .click(within(grains).getByRole('button', { name: 'Accept current' }));
    assert.deepEqual(calls, [
      ['/items/flour-id/resolve', 'POST', { decision: 'accept-current' }],
    ]);
  } finally {
    cleanup();
  }
});

test('only calculated items can be excluded; hand-added items are removed', async () => {
  const React = await import('react');
  const { render, cleanup, screen } = await import('@testing-library/react');
  const { ShoppingPanel } =
    await import('../../src/features/household/shopping');
  const item = (kind: ShoppingItem['kind']): ShoppingItem => ({
    id: kind,
    kind,
    label: kind,
    category: 'misc',
    amount: null,
    unit: null,
    decisions: {
      purchased: false,
      onHand: false,
      excluded: false,
      overrideAmount: null,
      overrideCategory: null,
    },
    sources: [],
    review: null,
  });
  render(
    React.createElement(ShoppingPanel, {
      busy: false,
      result: {
        mode: 'finalized',
        list: {
          id: 'list-id',
          revision: '"list-id-1"',
          items: [item('calculated'), item('manual')],
          removedReviews: [],
        },
      },
      send: async () => true,
    }),
  );
  try {
    assert.equal(screen.getAllByLabelText('Excluded').length, 1);
    assert.ok(screen.getByRole('button', { name: 'Remove manual' }));
    assert.equal(
      screen.queryByRole('button', { name: 'Remove calculated' }),
      null,
    );
  } finally {
    cleanup();
  }
});
