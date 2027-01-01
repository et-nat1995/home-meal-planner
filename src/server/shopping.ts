import type { Pool, PoolClient } from 'pg';
import { revisionTag } from '../contracts/revision';
import {
  normalizeRequirement,
  readableVolume,
  reducedAmount,
} from './ingredient-requirement';
export { reducedAmount } from './ingredient-requirement';

type Queryable = Pool | PoolClient;
export type Amount = { numerator: string; denominator: string };
export const categories = [
  'protein',
  'carb',
  'dairy',
  'veg',
  'fruit',
  'misc',
] as const;
export type Category = (typeof categories)[number];
export type Decisions = {
  onHand: boolean;
  purchased: boolean;
  excluded: boolean;
  overrideAmount: Amount | null;
  overrideCategory: Category | null;
};
type Source = {
  id: string;
  slotId: string;
  dayOffset: number;
  recipeId: string;
  recipeVersion: number;
  recipeTitle: string;
  lineId: string;
  rawText: string;
  amount: Amount | null;
  originalUnit: string | null;
};
type ItemSnapshot = {
  id: string;
  label: string;
  amount: Amount | null;
  unit: string | null;
  category: Category;
  sources: Source[];
  decisions: Decisions;
};
type ReviewContext = {
  predecessorItemId: string;
  sourceListRevision: number;
  snapshot: ItemSnapshot;
};
type Review = { id: string; contexts: ReviewContext[] };
export type ShoppingItem = ItemSnapshot & {
  kind: 'calculated' | 'manual';
  review: Review | null;
};
export type ShoppingList = {
  id: string;
  revision: string;
  items: ShoppingItem[];
  removedReviews: Review[];
};

function amount(
  numerator: string | null,
  denominator: string | null,
): Amount | null {
  return numerator === null || denominator === null
    ? null
    : { numerator, denominator };
}

function add(a: Amount, b: Amount) {
  const an = BigInt(a.numerator),
    ad = BigInt(a.denominator);
  const bn = BigInt(b.numerator),
    bd = BigInt(b.denominator);
  return reducedAmount(an * bd + bn * ad, ad * bd);
}

type ItemRow = {
  id: string;
  kind: ShoppingItem['kind'];
  ingredient_id: string | null;
  label: string;
  quantity_numerator: string | null;
  quantity_denominator: string | null;
  unit_code: string | null;
  category: Category;
  purchased: boolean | null;
  on_hand: boolean | null;
  excluded: boolean | null;
  override_numerator: string | null;
  override_denominator: string | null;
  override_category: Category | null;
};
type SourceRow = {
  item_id: string;
  id: string;
  slot_id: string;
  day_offset: number;
  recipe_id: string;
  recipe_version: number;
  title: string;
  line_id: string;
  raw_text: string;
  quantity_numerator: string | null;
  quantity_denominator: string | null;
  original_unit: string | null;
};
type InternalItem = ShoppingItem & { ingredientId: string | null };
type InternalList = {
  id: string;
  rev: number;
  items: InternalItem[];
  removedReviews: Review[];
};

async function loadList(
  db: Queryable,
  householdId: string,
  planId: string,
): Promise<InternalList | null> {
  const {
    rows: [list],
  } = await db.query<{ id: string; revision: number }>(
    'SELECT id, revision FROM shopping_lists WHERE household_id=$1 AND plan_id=$2',
    [householdId, planId],
  );
  if (!list) return null;
  const scope = [householdId, list.id];
  const items = await db.query<ItemRow>(
    `SELECT i.*, d.purchased, d.on_hand, d.excluded, d.override_numerator,
            d.override_denominator, d.override_category
       FROM shopping_items i
       LEFT JOIN shopping_item_decisions d ON d.household_id=i.household_id AND d.list_id=i.list_id AND d.item_id=i.id
      WHERE i.household_id=$1 AND i.list_id=$2 AND i.retired_at IS NULL`,
    scope,
  );
  // Separate membership from future rerouting; only active rows form current sources.
  const sources = await db.query<SourceRow>(
    `SELECT ic.item_id,c.id,c.slot_id,s.day_offset,c.recipe_id,c.recipe_version,
            r.title,c.line_id,il.raw_text,il.quantity_numerator,il.quantity_denominator,coalesce(il.original_unit,il.unit_code) AS original_unit
       FROM shopping_item_contributions ic
       JOIN shopping_contributions c ON c.household_id=ic.household_id AND c.list_id=ic.list_id AND c.id=ic.contribution_id
       JOIN plan_slots s ON s.household_id=c.household_id AND s.plan_id=c.plan_id AND s.id=c.slot_id
       JOIN recipe_ingredient_lines il ON il.household_id=c.household_id AND il.recipe_id=c.recipe_id AND il.version=c.recipe_version AND il.line_id=c.line_id
       JOIN recipe_revisions r ON r.household_id=c.household_id AND r.recipe_id=c.recipe_id AND r.version=c.recipe_version
      WHERE ic.household_id=$1 AND ic.list_id=$2 AND c.retired_at IS NULL
      ORDER BY s.day_offset,il.position,c.id`,
    scope,
  );
  const reviews = await db.query<{
    id: string;
    target_item_id: string | null;
    contexts: ReviewContext[];
  }>(
    `SELECT r.id,r.target_item_id,
            coalesce(jsonb_agg(jsonb_build_object('predecessorItemId',c.predecessor_item_id,
             'sourceListRevision',c.source_list_revision,'snapshot',c.snapshot)
             ORDER BY c.source_list_revision,c.predecessor_item_id)
             FILTER (WHERE c.predecessor_item_id IS NOT NULL),'[]') AS contexts
       FROM shopping_reviews r
       LEFT JOIN shopping_review_contexts c ON c.household_id=r.household_id AND c.list_id=r.list_id AND c.review_id=r.id
      WHERE r.household_id=$1 AND r.list_id=$2 AND r.resolved_at IS NULL
      GROUP BY r.id,r.target_item_id ORDER BY r.id`,
    scope,
  );
  const byItem = new Map<string, Source[]>();
  for (const s of sources.rows) {
    const values = byItem.get(s.item_id) ?? [];
    values.push({
      id: s.id,
      slotId: s.slot_id,
      dayOffset: s.day_offset,
      recipeId: s.recipe_id,
      recipeVersion: s.recipe_version,
      recipeTitle: s.title,
      lineId: s.line_id,
      rawText: s.raw_text,
      amount: amount(s.quantity_numerator, s.quantity_denominator),
      originalUnit: s.original_unit,
    });
    byItem.set(s.item_id, values);
  }
  const byTarget = new Map(
    reviews.rows.map((r) => [
      r.target_item_id,
      { id: r.id, contexts: r.contexts },
    ]),
  );
  return {
    id: list.id,
    rev: list.revision,
    items: items.rows
      .map((i) => ({
        id: i.id,
        kind: i.kind,
        ingredientId: i.ingredient_id,
        label: i.label,
        amount: amount(i.quantity_numerator, i.quantity_denominator),
        unit: i.unit_code,
        category: i.category,
        sources: byItem.get(i.id) ?? [],
        decisions: {
          onHand: i.on_hand ?? false,
          purchased: i.purchased ?? false,
          excluded: i.excluded ?? false,
          overrideAmount: amount(i.override_numerator, i.override_denominator),
          overrideCategory: i.override_category,
        },
        review: byTarget.get(i.id) ?? null,
      }))
      .sort(
        (a, b) =>
          a.category.localeCompare(b.category) ||
          a.label.localeCompare(b.label) ||
          a.id.localeCompare(b.id),
      ),
    removedReviews: reviews.rows
      .filter((r) => r.target_item_id === null)
      .map(({ id, contexts }) => ({ id, contexts })),
  };
}

function dto(list: InternalList): ShoppingList {
  return {
    id: list.id,
    revision: revisionTag('list', list.id, list.rev),
    items: list.items.map((item) => ({
      ...snapshot(item),
      kind: item.kind,
      review: item.review,
    })),
    removedReviews: list.removedReviews,
  };
}

export async function readShoppingList(
  db: Queryable,
  householdId: string,
  planId: string,
): Promise<ShoppingList | null> {
  const result = await loadList(db, householdId, planId);
  return result && dto(result);
}

/** Matches the key that a recipe's "Matching name" is stored under. */
function ingredientKey(name: string) {
  return name.toLowerCase().normalize('NFC');
}

/** A corrected category also applies to this ingredient on later lists. */
export async function rememberCategory(
  client: PoolClient,
  householdId: string,
  listId: string,
  itemId: string,
  category: Category,
) {
  const {
    rows: [item],
  } = await client.query<{ label: string; ingredient_id: string | null }>(
    `SELECT label,ingredient_id FROM shopping_items
      WHERE household_id=$1 AND list_id=$2 AND id=$3`,
    [householdId, listId, itemId],
  );
  if (item.ingredient_id)
    await client.query(
      'UPDATE ingredients SET category=$3 WHERE household_id=$1 AND id=$2',
      [householdId, item.ingredient_id, category],
    );
  else
    await client.query(
      `INSERT INTO ingredients(household_id,normalized_key,name,category)
       VALUES($1,$2,$3,$4)
       ON CONFLICT(household_id,normalized_key) DO UPDATE SET category=excluded.category`,
      [householdId, ingredientKey(item.label), item.label, category],
    );
}

type Requirement = {
  slot_id: string;
  recipe_id: string;
  recipe_version: number;
  line_id: string;
  ingredient_id: string | null;
  raw_text: string;
  name: string | null;
  category: Category | null;
  quantity_numerator: string | null;
  quantity_denominator: string | null;
  unit_code: string | null;
  original_unit: string | null;
};
type Group = {
  ids: string[];
  label: string;
  ingredientId: string | null;
  amount: Amount | null;
  unit: string | null;
  category: Category;
};
function key(ids: string[]) {
  return [...ids].sort().join(':');
}
function snapshot(item: InternalItem): ItemSnapshot {
  const { id, label, amount, unit, category, sources, decisions } = item;
  return { id, label, amount, unit, category, sources, decisions };
}

async function openReview(
  client: PoolClient,
  scope: [string, string],
  id: string,
  removed: boolean,
  predecessors: InternalItem[],
  sourceRev: number,
) {
  const target = removed ? 'removed_item_id' : 'target_item_id';
  await client.query(
    `INSERT INTO shopping_reviews (household_id,list_id,${target}) VALUES ($1,$2,$3)
     ON CONFLICT DO NOTHING`,
    [...scope, id],
  );
  const {
    rows: [review],
  } = await client.query<{ id: string }>(
    `SELECT id FROM shopping_reviews WHERE household_id=$1 AND list_id=$2 AND ${target}=$3 AND resolved_at IS NULL`,
    [...scope, id],
  );
  const contexts = predecessors.flatMap((item) => [
    {
      predecessorItemId: item.id,
      sourceListRevision: sourceRev,
      snapshot: snapshot(item),
    },
    ...(item.review?.contexts ?? []),
  ]);
  for (const context of contexts) {
    await client.query(
      `INSERT INTO shopping_review_contexts
         (household_id,list_id,review_id,predecessor_item_id,source_list_revision,snapshot)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
      [
        ...scope,
        review.id,
        context.predecessorItemId,
        context.sourceListRevision,
        JSON.stringify(context.snapshot),
      ],
    );
  }
}

/** Call inside an existing transaction holding the household row lock. */
export async function reconcileShoppingList(
  client: PoolClient,
  householdId: string,
  planId: string,
): Promise<ShoppingList> {
  const inserted = await client.query(
    'INSERT INTO shopping_lists (household_id,plan_id) VALUES ($1,$2) ON CONFLICT (household_id,plan_id) DO NOTHING',
    [householdId, planId],
  );
  const previous = (await loadList(client, householdId, planId))!;
  const scope: [string, string] = [householdId, previous.id];
  const requirements = await client.query<Requirement>(
    `SELECT s.id AS slot_id,s.recipe_id,s.recipe_version,il.line_id,il.ingredient_id,il.raw_text,
            il.quantity_numerator,il.quantity_denominator,il.unit_code,il.original_unit,
            i.name,i.category
       FROM plan_slots s
       JOIN recipe_ingredient_lines il ON il.household_id=s.household_id AND il.recipe_id=s.recipe_id AND il.version=s.recipe_version
       LEFT JOIN ingredients i ON i.household_id=il.household_id AND i.id=il.ingredient_id
      WHERE s.household_id=$1 AND s.plan_id=$2
      ORDER BY s.day_offset,il.position`,
    [householdId, planId],
  );
  const known = await client.query<{ key: string; category: Category }>(
    'SELECT normalized_key AS key,category FROM ingredients WHERE household_id=$1',
    [householdId],
  );
  const categoryByKey = new Map(
    known.rows.map(({ key, category }) => [key, category]),
  );
  const priorItems = previous.items.filter(
    (current) => current.kind === 'calculated',
  );
  const oldByGroup = new Map(
    priorItems.map((item) => [key(item.sources.map((s) => s.id)), item]),
  );
  const groups = new Map<string, Group>();
  const active = new Set<string>();
  let updatedContributions = false;
  for (const row of requirements.rows) {
    const {
      rows: [contribution],
    } = await client.query<{ id: string; changed: boolean }>(
      `INSERT INTO shopping_contributions
         (household_id,list_id,plan_id,slot_id,recipe_id,recipe_version,line_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (household_id,list_id,slot_id,recipe_id,line_id) WHERE retired_at IS NULL
       DO UPDATE SET recipe_version=excluded.recipe_version
         WHERE shopping_contributions.recipe_version<>excluded.recipe_version
       RETURNING id,true AS changed`,
      [
        ...scope,
        planId,
        row.slot_id,
        row.recipe_id,
        row.recipe_version,
        row.line_id,
      ],
    );
    const current =
      contribution ??
      (
        await client.query<{ id: string; changed: boolean }>(
          `SELECT id,false AS changed FROM shopping_contributions
        WHERE household_id=$1 AND list_id=$2 AND slot_id=$3 AND recipe_id=$4 AND line_id=$5 AND retired_at IS NULL`,
          [...scope, row.slot_id, row.recipe_id, row.line_id],
        )
      ).rows[0];
    updatedContributions ||= current.changed;
    active.add(current.id);
    const value = amount(row.quantity_numerator, row.quantity_denominator);
    const normalized = normalizeRequirement({
      rawText: row.raw_text,
      name: row.name,
      amount: value,
      unitCode: row.unit_code,
      originalUnit: row.original_unit,
    });
    const unit = normalized?.unit ?? row.original_unit ?? row.unit_code;
    const quantity = normalized?.amount ?? value;
    const groupKey = normalized ? `group:${normalized.key}` : current.id;
    const existing = groups.get(groupKey);
    if (existing && quantity && existing.amount) {
      existing.ids.push(current.id);
      existing.amount = add(existing.amount, quantity);
      // Use a stored ingredient as the display/foreign-key representative,
      // whichever slot order contributes the unstructured line first.
      if (
        row.ingredient_id &&
        (!existing.ingredientId || row.ingredient_id < existing.ingredientId)
      ) {
        existing.ingredientId = row.ingredient_id;
        existing.label = row.name ?? existing.label;
        existing.category = row.category ?? existing.category;
      }
    } else {
      const label = row.name ?? normalized?.name ?? row.raw_text;
      groups.set(groupKey, {
        ids: [current.id],
        label,
        ingredientId: row.ingredient_id,
        amount: quantity,
        unit,
        category:
          row.category ?? categoryByKey.get(ingredientKey(label)) ?? 'misc',
      });
    }
  }

  const surviving = new Set<string>();
  const destinations: {
    id: string;
    group: Group;
    predecessors: InternalItem[];
    needsReview: boolean;
    rewriteMembership: boolean;
  }[] = [];
  let changed = updatedContributions;
  for (const group of groups.values()) {
    if (group.amount)
      Object.assign(group, readableVolume(group.amount, group.unit));
    const prior = oldByGroup.get(key(group.ids));
    const predecessors = prior
      ? [prior]
      : priorItems.filter((item) =>
          item.sources.some((s) => group.ids.includes(s.id)),
        );
    const differs =
      !prior ||
      prior.ingredientId !== group.ingredientId ||
      (group.ingredientId === null &&
        prior.label.trim().toLowerCase() !==
          group.label.trim().toLowerCase()) ||
      prior.unit !== group.unit ||
      JSON.stringify(prior.amount) !== JSON.stringify(group.amount);
    const update =
      differs ||
      prior.label !== group.label ||
      prior.category !== group.category;
    const value = [
      group.ingredientId,
      group.label,
      group.unit,
      group.amount?.numerator ?? null,
      group.amount?.denominator ?? null,
      group.category,
    ];
    let itemId = prior?.id;
    if (!itemId) {
      const {
        rows: [row],
      } = await client.query<{ id: string }>(
        `INSERT INTO shopping_items (household_id,list_id,kind,ingredient_id,label,unit_code,quantity_numerator,quantity_denominator,category)
         VALUES ($1,$2,'calculated',$3,$4,$5,$6,$7,$8) RETURNING id`,
        [...scope, ...value],
      );
      itemId = row.id;
    } else if (update) {
      await client.query(
        `UPDATE shopping_items SET ingredient_id=$4,label=$5,unit_code=$6,quantity_numerator=$7,
          quantity_denominator=$8,category=$9 WHERE household_id=$1 AND list_id=$2 AND id=$3`,
        [...scope, itemId, ...value],
      );
    }
    surviving.add(itemId);
    changed ||= update;
    destinations.push({
      id: itemId,
      group,
      predecessors,
      needsReview: differs && predecessors.length > 0,
      rewriteMembership: !prior,
    });
  }
  for (const item of priorItems) {
    if (surviving.has(item.id)) continue;
    changed = true;
    if (!item.sources.some((s) => active.has(s.id))) {
      await openReview(client, scope, item.id, true, [item], previous.rev);
    }
    await client.query(
      'DELETE FROM shopping_item_contributions WHERE household_id=$1 AND list_id=$2 AND item_id=$3',
      [...scope, item.id],
    );
    await client.query(
      'UPDATE shopping_items SET retired_at=clock_timestamp() WHERE household_id=$1 AND list_id=$2 AND id=$3',
      [...scope, item.id],
    );
    await client.query(
      'UPDATE shopping_reviews SET resolved_at=clock_timestamp() WHERE household_id=$1 AND list_id=$2 AND target_item_id=$3 AND resolved_at IS NULL',
      [...scope, item.id],
    );
  }
  for (const entry of destinations) {
    if (entry.rewriteMembership) {
      for (const contributionId of entry.group.ids) {
        await client.query(
          'INSERT INTO shopping_item_contributions (household_id,list_id,item_id,contribution_id) VALUES ($1,$2,$3,$4)',
          [...scope, entry.id, contributionId],
        );
      }
    }
    if (entry.needsReview) {
      await openReview(
        client,
        scope,
        entry.id,
        false,
        entry.predecessors,
        previous.rev,
      );
      await client.query(
        'DELETE FROM shopping_item_decisions WHERE household_id=$1 AND list_id=$2 AND item_id=$3',
        [...scope, entry.id],
      );
    }
  }
  const retired = await client.query(
    `UPDATE shopping_contributions SET retired_at=clock_timestamp()
      WHERE household_id=$1 AND list_id=$2 AND retired_at IS NULL AND NOT(id=ANY($3::uuid[]))`,
    [...scope, [...active]],
  );
  if ((changed || (retired.rowCount ?? 0) > 0) && !inserted.rowCount) {
    await bumpShoppingRevision(client, householdId, previous.id);
  }
  return (await readShoppingList(client, householdId, planId))!;
}

export async function bumpShoppingRevision(
  client: PoolClient,
  householdId: string,
  listId: string,
) {
  await client.query(
    'UPDATE shopping_lists SET revision=revision+1 WHERE household_id=$1 AND id=$2',
    [householdId, listId],
  );
}
