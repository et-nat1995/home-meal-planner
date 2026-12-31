'use client';

import { useState, type FormEvent } from 'react';
import { readAmount, showAmount } from './format.mjs';
import type { Ingredient, Recipe, RecipeResponse } from './wire';

const unitOptions = [
  ['', 'No unit'],
  ['each', 'each'],
  ['tsp', 'tsp'],
  ['tbsp', 'tbsp'],
  ['cup', 'cup'],
  ['ml', 'mL'],
  ['l', 'L'],
  ['g', 'g'],
  ['kg', 'kg'],
  ['lb', 'lb'],
  ['mg', 'mg'],
] as const;

type Row = { key: number; ingredient: Ingredient; amount: string };

function blankRow(key: number): Row {
  return { key, ingredient: { rawText: '' }, amount: '' };
}

export type RecipeForm = {
  title: string;
  notes: string;
  yieldText: string | null;
  tags: string[];
  sourceUrl: string | null;
  sourceDescription: string | null;
  ingredients: Ingredient[];
  steps: string[];
};

export function RecipeEditor({
  current,
  busy,
  onSave,
  onCancel,
  onArchive,
}: {
  current: RecipeResponse | null;
  busy: boolean;
  onSave: (form: RecipeForm) => void;
  onCancel: () => void;
  onArchive?: () => void;
}) {
  const recipe = current?.recipe;
  const [nextKey, setNextKey] = useState((recipe?.ingredients.length ?? 1) + 1);
  const [rows, setRows] = useState<Row[]>(() =>
    recipe?.ingredients.length
      ? recipe.ingredients.map((ingredient, key) => ({
          key,
          ingredient,
          amount: ingredient.amount ? showAmount(ingredient.amount) : '',
        }))
      : [blankRow(0)],
  );
  const [validation, setValidation] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(false);

  function updateRow(key: number, update: (row: Row) => Row) {
    setRows((currentRows) =>
      currentRows.map((row) => (row.key === key ? update(row) : row)),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    // After a conflict, `current` is newer than these rows. A line removed
    // by the other person is saved again as a new line.
    const savedIds = new Set(recipe?.ingredients.map(({ id }) => id));
    try {
      const ingredients = rows
        .map(({ ingredient, amount }) => ({
          ...ingredient,
          id: savedIds.has(ingredient.id) ? ingredient.id : undefined,
          rawText: ingredient.rawText.trim(),
          amount: readAmount(amount),
        }))
        .filter((ingredient) => ingredient.rawText);
      const steps = String(form.get('steps') ?? '')
        .split('\n')
        .map((step) => step.trim())
        .filter(Boolean);
      if (!ingredients.length || !steps.length)
        throw new Error('Add at least one ingredient and one step.');
      setValidation('');
      onSave({
        title: String(form.get('title') ?? '').trim(),
        notes: String(form.get('notes') ?? ''),
        yieldText: String(form.get('yieldText') ?? '').trim() || null,
        tags: String(form.get('tags') ?? '')
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        sourceUrl: String(form.get('sourceUrl') ?? '').trim() || null,
        sourceDescription:
          String(form.get('sourceDescription') ?? '').trim() || null,
        ingredients,
        steps,
      });
    } catch (error) {
      setValidation(
        error instanceof Error ? error.message : 'Check the recipe fields.',
      );
    }
  }

  return (
    <form className="workspaceForm listCard" onSubmit={submit}>
      <h3>{recipe ? 'Edit recipe' : 'Add a recipe'}</h3>
      <label>
        Recipe title
        <input
          name="title"
          defaultValue={recipe?.title}
          maxLength={120}
          required
        />
      </label>
      <label>
        Notes{' '}
        <textarea name="notes" defaultValue={recipe?.notes ?? ''} rows={2} />
      </label>
      <details>
        <summary>Servings, tags, and source (optional)</summary>
        <div className="workspaceForm">
          <label>
            Servings or yield
            <input
              name="yieldText"
              defaultValue={recipe?.yieldText ?? ''}
              maxLength={160}
            />
          </label>
          <label>
            Tags, comma separated
            <input name="tags" defaultValue={recipe?.tags.join(', ')} />
          </label>
          <label>
            Source URL
            <input
              name="sourceUrl"
              type="url"
              defaultValue={recipe?.sourceUrl ?? ''}
            />
          </label>
          <label>
            Source note
            <input
              name="sourceDescription"
              defaultValue={recipe?.sourceDescription ?? ''}
              maxLength={500}
            />
          </label>
        </div>
      </details>
      <p>
        Write ingredients as you normally would. Add a matching name, amount,
        and unit only when you know them.
      </p>
      {rows.map(({ key, ingredient, amount }, index) => (
        <fieldset key={key} className="ingredientFields">
          <legend>Ingredient {index + 1}</legend>
          <label>
            Original ingredient text
            <input
              value={ingredient.rawText}
              maxLength={300}
              onChange={(event) => {
                const rawText = event.target.value;
                updateRow(key, (row) => ({
                  ...row,
                  ingredient: { ...row.ingredient, rawText },
                }));
              }}
            />
          </label>
          <label>
            Matching name
            <input
              placeholder="e.g. flour"
              value={ingredient.ingredientName ?? ''}
              onChange={(event) => {
                const ingredientName = event.target.value;
                updateRow(key, (row) => ({
                  ...row,
                  ingredient: {
                    ...row.ingredient,
                    ingredientName,
                    ingredientId: undefined,
                  },
                }));
              }}
            />
          </label>
          <label>
            Amount
            <input
              placeholder="e.g. 1 1/2"
              value={amount}
              onChange={(event) => {
                const value = event.target.value;
                updateRow(key, (row) => ({ ...row, amount: value }));
              }}
            />
          </label>
          <label>
            Unit
            <select
              value={ingredient.unitCode ?? ''}
              onChange={(event) => {
                const unitCode = event.target.value || null;
                updateRow(key, (row) => ({
                  ...row,
                  ingredient: {
                    ...row.ingredient,
                    unitCode,
                    originalUnit: unitCode,
                  },
                }));
              }}
            >
              {unitOptions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {rows.length > 1 && (
            <button
              type="button"
              className="workspaceButton"
              onClick={() =>
                setRows((value) => value.filter((row) => row.key !== key))
              }
            >
              Remove ingredient {index + 1}
            </button>
          )}
        </fieldset>
      ))}
      <button
        type="button"
        className="workspaceButton"
        onClick={() => {
          setRows((value) => [...value, blankRow(nextKey)]);
          setNextKey((value) => value + 1);
        }}
      >
        Add ingredient
      </button>
      <label>
        Steps (one per line)
        <textarea
          name="steps"
          rows={4}
          defaultValue={recipe?.steps.join('\n')}
          required
        />
      </label>
      {validation && <p role="alert">{validation}</p>}
      <div className="workspaceActions">
        <button className="primary" type="submit" disabled={busy}>
          Save recipe
        </button>
        <button type="button" className="workspaceButton" onClick={onCancel}>
          Cancel
        </button>
        {onArchive && (
          <button
            type="button"
            className="workspaceButton"
            disabled={busy}
            onClick={() =>
              confirmArchive ? onArchive() : setConfirmArchive(true)
            }
          >
            {confirmArchive ? 'Confirm archive' : 'Archive recipe'}
          </button>
        )}
      </div>
    </form>
  );
}

export function RecipeCards({
  recipes,
  onOpen,
}: {
  recipes: Recipe[];
  onOpen: (id: string) => void;
}) {
  if (!recipes.length)
    return <p>No saved recipes match. Add a family favorite to get started.</p>;
  return (
    <div className="recipeGrid">
      {recipes.map((recipe) => (
        <button
          className="recipeCard"
          key={recipe.id}
          onClick={() => onOpen(recipe.id)}
        >
          <div className="mealArt" aria-hidden="true">
            <span>✳</span>
          </div>
          <div className="mealBody">
            <h3>{recipe.title}</h3>
            {recipe.notes && <p>{recipe.notes}</p>}
          </div>
        </button>
      ))}
    </div>
  );
}
