'use client';

import { useState, type FormEvent } from 'react';
import { readAmount, showAmount } from './format.mjs';
import type {
  ItemSource,
  ListResponse,
  ShoppingItem,
  ShoppingReview,
} from './wire';

const categories = [
  ['protein', 'Protein'],
  ['carb', 'Grains / starch'],
  ['dairy', 'Dairy'],
  ['veg', 'Vegetables'],
  ['fruit', 'Fruit'],
  ['misc', 'Other'],
] as const;

type SendShopping = (
  path: string,
  method: string,
  body?: unknown,
) => Promise<boolean>;

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday'];

function Sources({ sources }: { sources: ItemSource[] }) {
  if (!sources.length) return null;
  return (
    <ul>
      {sources.map((source, index) => (
        <li key={index}>
          {[
            source.dayOffset === undefined ? undefined : days[source.dayOffset],
            source.recipeTitle,
            source.rawText,
          ]
            .filter(Boolean)
            .join(' · ') || 'Planned ingredient'}
        </li>
      ))}
    </ul>
  );
}

function Context({ review }: { review: ShoppingReview }) {
  if (!review.contexts.length) return null;
  return (
    <details className="shoppingContext">
      <summary>Previous amounts and choices</summary>
      {review.contexts.map(
        ({ predecessorItemId, sourceListRevision, snapshot }) => {
          const { decisions } = snapshot;
          const choices = [
            decisions.purchased && 'Previously purchased',
            decisions.onHand && 'Previously on hand',
            decisions.excluded && 'Previously excluded',
            decisions.overrideAmount &&
              'Quantity adjusted to ' + showAmount(decisions.overrideAmount),
            decisions.overrideCategory &&
              'Category adjusted to ' +
                (categories.find(
                  ([key]) => key === decisions.overrideCategory,
                )?.[1] ?? decisions.overrideCategory),
          ].filter(Boolean);
          return (
            <div key={predecessorItemId + ':' + sourceListRevision}>
              <p>
                <strong>{snapshot.label}:</strong> {showAmount(snapshot.amount)}
                {snapshot.unit ? ' ' + snapshot.unit : ''}
              </p>
              {choices.length > 0 && <p>{choices.join(' · ')}</p>}
              <Sources sources={snapshot.sources} />
            </div>
          );
        },
      )}
    </details>
  );
}

function ShoppingRow({
  item,
  busy,
  send,
}: {
  item: ShoppingItem;
  busy: boolean;
  send: SendShopping;
}) {
  const [error, setError] = useState('');
  const decisions = item.decisions;
  const itemPath = '/items/' + item.id;
  const decidedAmount = decisions.overrideAmount ?? item.amount;
  const resolvedCategory = decisions.overrideCategory ?? item.category;
  function saveOverride(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    try {
      const overrideAmount = readAmount(String(fields.get('quantity') ?? ''));
      const overrideCategory = String(fields.get('category') ?? '') || null;
      setError('');
      void send(
        item.review ? itemPath + '/resolve' : itemPath,
        item.review ? 'POST' : 'PATCH',
        {
          ...(item.review ? { decision: 'set' } : {}),
          overrideAmount,
          overrideCategory,
        },
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Check the override.');
    }
  }
  return (
    <article className="shoppingRow">
      <div className="listItem">
        <input
          type="checkbox"
          checked={decisions.purchased}
          disabled={busy || Boolean(item.review)}
          aria-label={'Purchased ' + item.label}
          onChange={(event) =>
            void send(itemPath, 'PATCH', { purchased: event.target.checked })
          }
        />
        <span>
          <strong>{item.label}</strong>
          <small>
            {item.kind === 'manual'
              ? 'Added manually'
              : categories.find(([key]) => key === resolvedCategory)?.[1]}
          </small>
        </span>
        <b>
          {showAmount(decidedAmount)}
          {item.unit ? ' ' + item.unit : ''}
        </b>
      </div>
      {item.sources.length > 0 && (
        <details className="shoppingContext">
          <summary>Where this comes from</summary>
          <Sources sources={item.sources} />
        </details>
      )}
      {item.review ? (
        <div className="shoppingReview">
          <strong>Review needed</strong>
          <p>The requirement changed. Previous decisions are not applied.</p>
          <Context review={item.review} />
          <div className="workspaceActions">
            <button
              className="workspaceButton"
              disabled={busy}
              onClick={() =>
                void send(itemPath + '/resolve', 'POST', {
                  decision: 'accept-current',
                })
              }
            >
              Accept current
            </button>
            <button
              className="workspaceButton"
              disabled={busy}
              onClick={() =>
                void send(itemPath + '/resolve', 'POST', {
                  decision: 'set',
                  purchased: true,
                })
              }
            >
              Mark current purchased
            </button>
            <button
              className="workspaceButton"
              disabled={busy}
              onClick={() =>
                void send(itemPath + '/resolve', 'POST', {
                  decision: 'set',
                  onHand: true,
                })
              }
            >
              Mark current on hand
            </button>
          </div>
        </div>
      ) : (
        <div className="workspaceActions shoppingActions">
          <label>
            <input
              type="checkbox"
              checked={decisions.onHand}
              disabled={busy}
              onChange={(event) =>
                void send(itemPath, 'PATCH', { onHand: event.target.checked })
              }
            />{' '}
            On hand
          </label>
          {item.kind === 'calculated' ? (
            <label>
              <input
                type="checkbox"
                checked={decisions.excluded}
                disabled={busy}
                onChange={(event) =>
                  void send(itemPath, 'PATCH', {
                    excluded: event.target.checked,
                  })
                }
              />{' '}
              Excluded
            </label>
          ) : (
            <button
              className="workspaceButton"
              disabled={busy}
              onClick={() => void send('/manual-items/' + item.id, 'DELETE')}
            >
              Remove {item.label}
            </button>
          )}
        </div>
      )}
      {item.kind === 'calculated' && (
        <details className="shoppingContext">
          <summary>Adjust quantity or category</summary>
          <form
            className="workspaceForm"
            onSubmit={saveOverride}
            key={JSON.stringify([
              decisions.overrideAmount,
              decisions.overrideCategory,
            ])}
          >
            <small>
              Calculated amount: {showAmount(item.amount)} {item.unit}
            </small>
            <label>
              Override amount{' '}
              <input
                name="quantity"
                disabled={!item.unit}
                placeholder="Leave blank to use calculated amount"
                defaultValue={
                  decisions.overrideAmount
                    ? showAmount(decisions.overrideAmount)
                    : ''
                }
              />
            </label>
            <label>
              Category override
              <select
                name="category"
                defaultValue={decisions.overrideCategory ?? ''}
              >
                <option value="">Use calculated category</option>
                {categories.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="workspaceButton" disabled={busy}>
              Save adjustment
            </button>
          </form>
        </details>
      )}
    </article>
  );
}

export function ShoppingPanel({
  result,
  busy,
  send,
}: {
  result: ListResponse;
  busy: boolean;
  send: SendShopping;
}) {
  const [error, setError] = useState('');
  if (result.mode !== 'finalized')
    return (
      <div className="sectionHead">
        <div>
          <h2>Your shopping list</h2>
          <p>
            {result.mode === 'draft'
              ? 'Finalize this week to create the shopping list.'
              : 'Past weeks are read-only. The shopping list is not available for this week.'}
          </p>
        </div>
      </div>
    );

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const label = String(data.get('label') ?? '').trim();
      if (!label) throw new Error('Enter an item name.');
      const amount = readAmount(String(data.get('amount') ?? ''));
      const unit = String(data.get('unit') ?? '').trim() || null;
      const category = String(data.get('category') ?? 'misc');
      setError('');
      if (
        await send('/manual-items', 'POST', { label, amount, unit, category })
      )
        form.reset();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Check the item fields.',
      );
    }
  }

  return (
    <>
      <div className="sectionHead">
        <div>
          <h2>Your shopping list</h2>
          <p>Changes are saved to this household’s list.</p>
        </div>
        <span className="status">{result.list.items.length} items</span>
      </div>
      <form
        className="workspaceForm listCard"
        onSubmit={(event) => void addItem(event)}
      >
        <h3>Add something to the list</h3>
        <div className="workspaceFields">
          <label>
            Item name
            <input name="label" required maxLength={140} />
          </label>
          <label>
            Amount
            <input name="amount" placeholder="Optional" />
          </label>
          <label>
            Unit
            <input name="unit" placeholder="Optional" maxLength={20} />
          </label>
          <label>
            Category
            <select name="category" defaultValue="misc">
              {categories.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          Add item
        </button>
      </form>
      {result.list.items.length ? (
        categories.map(([category, title]) => {
          const items = result.list.items.filter(
            (item) =>
              (item.decisions.overrideCategory ?? item.category) === category,
          );
          if (!items.length) return null;
          return (
            <section
              className="listCard shoppingCategory"
              aria-label={title}
              key={category}
            >
              <h3>{title}</h3>
              {items.map((item) => (
                <ShoppingRow
                  item={item}
                  key={item.id}
                  busy={busy}
                  send={send}
                />
              ))}
            </section>
          );
        })
      ) : (
        <p className="listCard">
          No items yet. Add a recipe to the plan or an item above.
        </p>
      )}
      {result.list.removedReviews.length > 0 && (
        <section className="listCard">
          <h3>Removed items to review</h3>
          {result.list.removedReviews.map((review) => (
            <div key={review.id} className="shoppingReview">
              <p>
                {review.contexts[0]?.snapshot.label ??
                  'A planned ingredient is no longer needed.'}
              </p>
              <Context review={review} />
              <button
                className="workspaceButton"
                disabled={busy}
                onClick={() =>
                  void send(
                    '/removed-reviews/' + review.id + '/acknowledge',
                    'POST',
                  )
                }
              >
                Acknowledge removal
              </button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
