import type { ShoppingItem } from '../../lib/shopping.mjs';

type ShoppingPreviewProps = {
  items: ShoppingItem[];
  finalized: boolean;
  checked: string[];
  onToggle: (key: string) => void;
};

export function ShoppingPreview({
  items,
  finalized,
  checked,
  onToggle,
}: ShoppingPreviewProps) {
  return (
    <>
      <div className="sectionHead">
        <div>
          <div className="eyebrow">THE GROCERY RUN</div>
          <h2>Your shopping list</h2>
          <p>
            {finalized
              ? 'A sample list from your finalized plan.'
              : 'Preview based on your draft plan.'}
          </p>
        </div>
        <span className="status">
          {finalized ? '● Finalized sample' : '● Draft preview'}
        </span>
      </div>
      <div className="listCard">
        {items.length === 0 ? (
          <p>Add a recipe to your plan to see its ingredients here.</p>
        ) : (
          items.map((item, index) => {
            const key = `${item.name}-${item.unit}-${index}`;
            return (
              <label className="listItem" key={key}>
                <input
                  type="checkbox"
                  checked={checked.includes(key)}
                  onChange={() => onToggle(key)}
                />
                <span>
                  <strong>{item.name}</strong>
                  <small>For {item.meals.join(' & ')}</small>
                </span>
                <b>
                  {item.amount ?? 'As needed'} {item.unit}
                </b>
              </label>
            );
          })
        )}
      </div>
      <p className="listHint">
        This preview combines identical sample ingredients and units only.
        Shopping changes are temporary.
      </p>
    </>
  );
}
