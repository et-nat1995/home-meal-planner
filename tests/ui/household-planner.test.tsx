import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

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

test('the signed-in UI creates a recipe, plans dinner, finalizes, and checks off an item', async () => {
  const { render, cleanup, screen, waitFor, within } =
    await import('@testing-library/react');
  const { default: userEvent } = await import('@testing-library/user-event');
  const { HouseholdPlanner } =
    await import('../../src/features/household/planner');
  const monday = '2026-12-07';
  const weekPath = '/api/v1/weeks/' + monday;
  let created = false;
  let assigned = false;
  let finalized = false;
  let purchased = false;
  let listRevision = '"list-1"';
  let planRevision = '"plan-1"';
  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  const json = (value: unknown) => Response.json(value);
  globalThis.fetch = async (url, init) => {
    const method = init?.method ?? 'GET';
    calls.push(method + ' ' + url);
    if (url === '/api/v1/recipes' && method === 'POST') {
      const input = JSON.parse(String(init?.body));
      assert.equal(input.title, 'Bread');
      assert.deepEqual(input.ingredients[0].amount, {
        numerator: '3',
        denominator: '2',
      });
      created = true;
      return json({ recipe: { id: 'recipe', title: 'Bread' } });
    }
    if (url === '/api/v1/recipes')
      return json({
        recipes: created ? [{ id: 'recipe', title: 'Bread', notes: null }] : [],
        hasMore: false,
      });
    if (url === weekPath)
      return json({
        weekStart: monday,
        canEdit: true,
        mode: finalized ? 'finalized' : 'draft',
        revision: planRevision,
        calendar: { status: 'ready', scheme: 'diaspora' },
        days: Array.from({ length: 7 }, (_, index) => ({
          date: '2026-12-' + String(7 + index).padStart(2, '0'),
          calendarLabels: [],
          editable: index <= 3,
          dinner:
            index === 0 && assigned
              ? {
                  kind: 'recipe',
                  title: 'Bread',
                  recipeId: 'recipe',
                  archived: false,
                }
              : null,
        })),
      });
    if (url === weekPath + '/slots/' + monday + '/dinner' && method === 'PUT') {
      assert.equal(new Headers(init?.headers).get('if-match'), planRevision);
      assert.deepEqual(JSON.parse(String(init?.body)), {
        kind: 'recipe',
        recipeId: 'recipe',
      });
      assigned = true;
      planRevision = '"plan-2"';
      return json({});
    }
    if (url === weekPath + '/finalize' && method === 'POST') {
      assert.equal(new Headers(init?.headers).get('if-match'), '"plan-2"');
      finalized = true;
      planRevision = '"plan-3"';
      return json({});
    }
    const listPath = weekPath + '/shopping-list';
    if (url === listPath + '/items/flour' && method === 'PATCH') {
      assert.equal(new Headers(init?.headers).get('if-match'), listRevision);
      purchased = JSON.parse(String(init?.body)).purchased;
      listRevision = '"list-2"';
      return json({});
    }
    if (url === listPath)
      return json(
        finalized
          ? {
              mode: 'finalized',
              list: {
                id: 'list',
                revision: listRevision,
                removedReviews: [],
                items: [
                  {
                    id: 'flour',
                    kind: 'calculated',
                    label: 'flour',
                    unit: 'cup',
                    category: 'carb',
                    amount: { numerator: '3', denominator: '2' },
                    sources: [],
                    review: null,
                    decisions: {
                      purchased,
                      onHand: false,
                      excluded: false,
                      overrideAmount: null,
                      overrideCategory: null,
                    },
                  },
                ],
              },
            }
          : { mode: 'draft' },
      );
    return json({ error: { message: 'Unexpected request' } });
  };
  const user = userEvent.setup();
  render(
    <HouseholdPlanner monday={monday} memberName="Test cook">
      {null}
    </HouseholdPlanner>,
  );
  try {
    assert.ok(screen.getByText('Private household'));
    assert.equal(screen.queryByText('Sample preview'), null);
    await user.click(screen.getByRole('button', { name: /recipe library/i }));
    await user.click(screen.getByRole('button', { name: 'Add recipe' }));
    await user.type(screen.getByLabelText('Recipe title'), 'Bread');
    await user.click(screen.getByRole('button', { name: /weekly plan/i }));
    assert.equal(screen.queryByRole('button', { name: 'Save recipe' }), null);
    await user.click(screen.getByRole('button', { name: /recipe library/i }));
    assert.equal(
      (screen.getByLabelText('Recipe title') as HTMLInputElement).value,
      'Bread',
      'switching tabs keeps an unsaved recipe',
    );
    await user.type(
      screen.getByLabelText('Original ingredient text'),
      '1 1/2 cups flour',
    );
    await user.type(screen.getByLabelText('Matching name'), 'flour');
    await user.type(screen.getByLabelText('Amount'), '1 1/2');
    await user.selectOptions(screen.getByLabelText('Unit'), 'cup');
    await user.type(
      screen.getByLabelText('Steps (one per line)'),
      'Mix ingredients',
    );
    await user.click(screen.getByRole('button', { name: 'Save recipe' }));
    await screen.findByRole('button', { name: 'Bread' });
    await user.click(screen.getByRole('button', { name: /weekly plan/i }));
    await user.selectOptions(
      screen.getByLabelText('Choose dinner for Monday'),
      'recipe',
    );
    await screen.findByText('Dinner saved.');
    const mondayControls = screen
      .getByLabelText('Choose dinner for Monday')
      .closest('.dinnerControls');
    assert.ok(mondayControls instanceof HTMLElement);
    assert.equal(
      within(mondayControls).getByRole('button', { name: 'Save note' })
        .parentElement,
      within(mondayControls).getByRole('button', { name: 'Clear' })
        .parentElement,
    );
    const finalizeButton = screen.getByRole('button', {
      name: /finalize & see list/i,
    });
    assert.equal(
      finalizeButton.closest('.summaryActions'),
      screen
        .getByRole('button', { name: 'Suggest dinners for open slots' })
        .closest('.summaryActions'),
    );
    assert.ok(finalizeButton.closest('.summaryActions'));
    await user.click(finalizeButton);
    const checkbox = await screen.findByRole('checkbox', {
      name: 'Purchased flour',
    });
    await user.click(checkbox);
    await waitFor(() =>
      assert.equal((checkbox as HTMLInputElement).checked, true),
    );
    assert.ok(
      calls.includes('PATCH ' + weekPath + '/shopping-list/items/flour'),
    );
    // The other shopper unticks it; returning to the page shows that, and the
    // next tap carries the new revision, so it is not refused.
    purchased = false;
    listRevision = '"list-3"';
    Object.defineProperty(document, 'hidden', {
      value: false,
      configurable: true,
    });
    document.dispatchEvent(new dom.window.Event('visibilitychange'));
    await waitFor(() =>
      assert.equal((checkbox as HTMLInputElement).checked, false),
    );
    await user.click(checkbox);
    await waitFor(() =>
      assert.equal((checkbox as HTMLInputElement).checked, true),
    );
  } finally {
    cleanup();
    globalThis.fetch = originalFetch;
  }
});
