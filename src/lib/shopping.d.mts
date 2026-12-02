export type Ingredient = { name: string; amount: number | null; unit: string };
export type ShoppingItem = Ingredient & { meals: string[] };
export function buildShoppingList(
  meals: { meal: string; ingredients: Ingredient[] }[],
): ShoppingItem[];
