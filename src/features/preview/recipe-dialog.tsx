import { useEffect, useRef } from 'react';
import type { Recipe } from './sample-data';

export function RecipeDialog({
  recipe,
  onClose,
}: {
  recipe: Recipe;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="modal"
      ref={dialog}
      onClose={onClose}
      aria-labelledby="recipe-title"
    >
      <button
        className="close"
        aria-label="Close recipe"
        onClick={() => dialog.current?.close()}
      >
        ×
      </button>
      <div className="eyebrow">SAMPLE RECIPE · {recipe.time.toUpperCase()}</div>
      <h2 id="recipe-title">{recipe.title}</h2>
      <p>{recipe.description}</p>
      <h3>Ingredients</h3>
      <ul>
        {recipe.ingredients.map((item, index) => (
          <li key={index}>
            {item.amount} {item.unit} {item.name}
          </li>
        ))}
      </ul>
      <h3>Method</h3>
      <ol>
        {recipe.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </dialog>
  );
}
