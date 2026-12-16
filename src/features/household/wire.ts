import type { Amount } from './format.mjs';

export type Recipe = { id: string; title: string; notes: string | null };
export type Ingredient = {
  id?: string;
  rawText: string;
  ingredientId?: string | null;
  ingredientName?: string | null;
  amount?: Amount | null;
  originalUnit?: string | null;
  unitCode?: string | null;
};
export type RecipeDetail = Recipe & {
  archived: boolean;
  yieldText: string | null;
  tags: string[];
  sourceUrl: string | null;
  sourceDescription: string | null;
  ingredients: Ingredient[];
  steps: string[];
};
export type RecipeResponse = { recipe: RecipeDetail; etag: string };

export type Dinner =
  | { kind: 'note'; text: string }
  | {
      kind: 'recipe';
      recipeId: string;
      title: string;
      archived: boolean;
      ingredients?: { rawText: string }[];
      steps?: string[];
    };
export type Day = {
  date: string;
  editable: boolean;
  dinner: Dinner | null;
  calendarLabels: {
    key: string;
    kind: 'shabbat' | 'holiday';
    phase: 'evening' | 'day';
    label: string;
  }[];
};
export type Week = {
  weekStart: string;
  mode: 'draft' | 'finalized' | 'historical';
  revision: string;
  canEdit: boolean;
  days: Day[];
  calendar: { status: 'ready' | 'unavailable'; scheme: 'diaspora' | 'israel' };
};

export type Decisions = {
  purchased: boolean;
  onHand: boolean;
  excluded: boolean;
  overrideAmount: Amount | null;
  overrideCategory: string | null;
};
export type ItemSource = {
  dayOffset?: number;
  recipeTitle?: string;
  rawText?: string;
};
export type ShoppingItem = {
  id: string;
  kind: 'manual' | 'calculated';
  label: string;
  category: string;
  amount: Amount | null;
  unit: string | null;
  decisions: Decisions;
  sources: ItemSource[];
  review: ShoppingReview | null;
};
export type ShoppingReview = {
  id: string;
  contexts: {
    predecessorItemId: string;
    sourceListRevision: number;
    snapshot: Pick<
      ShoppingItem,
      'label' | 'amount' | 'unit' | 'decisions' | 'sources'
    >;
  }[];
};
export type ShoppingList = {
  id: string;
  revision: string;
  items: ShoppingItem[];
  removedReviews: ShoppingReview[];
};
export type ListResponse =
  { mode: 'draft' | 'historical' } | { mode: 'finalized'; list: ShoppingList };

export class RequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    revision?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined)
    headers.set('Content-Type', 'application/json');
  const revision = options.revision;
  if (revision)
    headers.set(
      'If-Match',
      revision.startsWith('"') ? revision : '"' + revision + '"',
    );
  const response = await fetch('/api/v1' + path, {
    method: options.method ?? 'GET',
    cache: 'no-store',
    headers,
    signal: options.signal,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const value = await response.json().catch(() => undefined);
  if (!response.ok)
    throw new RequestError(
      response.status,
      value?.error?.message ?? 'The request did not complete.',
    );
  return value as T;
}
