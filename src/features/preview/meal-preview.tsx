'use client';

import { useState } from 'react';
import { buildShoppingList } from '../../lib/shopping.mjs';
import { PreviewShell, type PreviewTab } from './preview-shell';
import { RecipeDialog } from './recipe-dialog';
import { RecipeLibrary } from './recipe-library';
import { days, recipes, type Recipe } from './sample-data';
import { ShoppingPreview } from './shopping-preview';
import { WeeklyPlan } from './weekly-plan';

export function MealPreview() {
  const [plan, setPlan] = useState(['lemon', 'pasta', '', 'salmon']);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [finalized, setFinalized] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const [tab, setTab] = useState<PreviewTab>('plan');

  const shoppingList = buildShoppingList(
    plan.flatMap((id, index) => {
      const recipe = recipes.find((item) => item.id === id);
      return recipe
        ? [{ meal: days[index], ingredients: recipe.ingredients }]
        : [];
    }),
  );

  function changeMeal(index: number, recipeId: string) {
    setPlan((current) =>
      current.map((value, i) => (i === index ? recipeId : value)),
    );
    setFinalized(false);
    setChecked([]);
  }

  function toggleItem(key: string) {
    setChecked((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key],
    );
  }

  return (
    <>
      <PreviewShell tab={tab} onChangeTab={setTab}>
        {tab === 'plan' && (
          <WeeklyPlan
            plan={plan}
            finalized={finalized}
            onChangeMeal={changeMeal}
            onOpenRecipe={setSelectedRecipe}
            onFinalize={() => {
              setFinalized(true);
              setTab('list');
            }}
          />
        )}
        {tab === 'recipes' && (
          <RecipeLibrary onOpenRecipe={setSelectedRecipe} />
        )}
        {tab === 'list' && (
          <ShoppingPreview
            items={shoppingList}
            finalized={finalized}
            checked={checked}
            onToggle={toggleItem}
          />
        )}
      </PreviewShell>
      {selectedRecipe && (
        <RecipeDialog
          recipe={selectedRecipe}
          onClose={() => setSelectedRecipe(null)}
        />
      )}
    </>
  );
}
