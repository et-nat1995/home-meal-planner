/** A sample-data preview only; production reconciliation needs ADR-0004. */
export function buildShoppingList(meals) {
  const items = [];
  for (const meal of meals) {
    for (const ingredient of meal.ingredients) {
      const name = ingredient.name.trim().toLowerCase();
      const unit = ingredient.unit.trim().toLowerCase();
      const existing =
        ingredient.amount === null
          ? undefined
          : items.find(
              (item) =>
                item.name === name &&
                item.unit === unit &&
                item.amount !== null,
            );
      if (existing) {
        existing.amount += ingredient.amount;
        if (!existing.meals.includes(meal.meal)) existing.meals.push(meal.meal);
      } else {
        items.push({
          name,
          unit,
          amount: ingredient.amount,
          meals: [meal.meal],
        });
      }
    }
  }
  return items;
}
