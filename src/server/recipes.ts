import type { Pool, PoolClient } from 'pg';
import {
  requireRevision,
  revisionTag,
  type Precondition,
} from '../contracts/revision';
import { reconcileShoppingList } from './shopping';
import type { getAuthorizedHousehold } from './household';

type AuthorizedMember = NonNullable<
  Awaited<ReturnType<typeof getAuthorizedHousehold>>
>;

export type RecipeSummary = {
  id: string;
  title: string;
  notes: string | null;
  tags: string[];
  revision: number;
};

export type RecipeCollection = {
  recipes: RecipeSummary[];
  hasMore: boolean;
};

// The dinner picker uses this list, so it must cover a whole family library.
const PAGE_SIZE = 500;
export const MAX_RECIPE_QUERY_LENGTH = 120;

export async function listHouseholdRecipes(
  pool: Pool,
  member: AuthorizedMember,
  query = '',
): Promise<RecipeCollection> {
  const { rows } = await pool.query<RecipeSummary>(
    `SELECT recipe.id, revision.title, revision.notes, revision.tags,
            recipe.current_version AS revision
       FROM recipes recipe
       JOIN recipe_revisions revision
         ON revision.household_id = recipe.household_id
        AND revision.recipe_id = recipe.id
        AND revision.version = recipe.current_version
      WHERE recipe.household_id = $1 AND recipe.archived_at IS NULL
        AND (
          $2 = '' OR strpos(lower(revision.title), lower($2)) > 0 OR EXISTS (
            SELECT 1 FROM unnest(revision.tags) tag WHERE strpos(lower(tag), lower($2)) > 0
          )
        )
        AND EXISTS (
          SELECT 1 FROM household_member member
           WHERE member.household_id = $1 AND member.person_id = $4
             AND member.revoked_at IS NULL
        )
      ORDER BY revision.created_at DESC, recipe.id
      LIMIT $3`,
    [member.householdId, query, PAGE_SIZE + 1, member.personId],
  );
  return {
    recipes: rows.slice(0, PAGE_SIZE),
    hasMore: rows.length > PAGE_SIZE,
  };
}

type Amount = { numerator: string; denominator: string };

type IngredientInput = {
  id: string | null;
  rawText: string;
  amount: Amount | null;
  originalUnit: string | null;
  unitCode: string | null;
  ingredientId: string | null;
  ingredientName: string | null;
};

export type RecipeDetail = RecipeSummary & {
  archived: boolean;
  yieldText: string | null;
  sourceUrl: string | null;
  sourceDescription: string | null;
  ingredients: (Omit<IngredientInput, 'id'> & { id: string })[];
  steps: string[];
};

export type ManualRecipeInput = {
  title: string;
  ingredients: IngredientInput[];
  steps: string[];
  notes: string | null;
  yieldText?: string | null;
  tags?: string[];
  sourceUrl?: string | null;
  sourceDescription?: string | null;
};

const inputKeys = new Set([
  'title',
  'ingredients',
  'steps',
  'notes',
  'yieldText',
  'tags',
  'sourceUrl',
  'sourceDescription',
]);
const lineKeys = new Set([
  'id',
  'rawText',
  'amount',
  'originalUnit',
  'unitCode',
  'ingredientId',
  'ingredientName',
]);

const MAX_BIGINT = 9223372036854775807n;

export function isRecipeUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      value,
    )
  );
}

function boundedText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string' || value.includes('\0')) return;
  const text = value.trim();
  return text.length > 0 && text.length <= max ? text : undefined;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value == null || (typeof value === 'string' && value.trim() === ''))
    return null;
  return boundedText(value, max);
}

function optionalId(value: unknown): string | null | undefined {
  if (value == null) return null;
  return isRecipeUuid(value) ? value.toLowerCase() : undefined;
}

function parseAmount(value: unknown): Amount | null | undefined {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return;
  const { numerator, denominator } = value as Record<string, unknown>;
  if (
    typeof numerator !== 'string' ||
    typeof denominator !== 'string' ||
    !/^\d{1,19}$/.test(numerator) ||
    !/^\d{1,19}$/.test(denominator)
  )
    return;
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  if (n > MAX_BIGINT || d === 0n || d > MAX_BIGINT) return;
  let a = n;
  let b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: String(n / a), denominator: String(d / a) };
}

function parseIngredient(line: unknown): IngredientInput | undefined {
  const input = typeof line === 'string' ? { rawText: line } : line;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  if (Object.keys(input).some((key) => !lineKeys.has(key))) return;
  const data = input as Record<string, unknown>;
  const rawText = boundedText(data.rawText, 300);
  const id = optionalId(data.id);
  const ingredientId = optionalId(data.ingredientId);
  const ingredientNameInput = optionalText(data.ingredientName, 160);
  const ingredientName =
    typeof ingredientNameInput === 'string'
      ? ingredientNameInput.normalize('NFC').replace(/\s+/gu, ' ')
      : ingredientNameInput;
  const originalUnit = optionalText(data.originalUnit, 50);
  const unitCode = optionalText(data.unitCode, 32);
  const amount = parseAmount(data.amount);
  if (
    !rawText ||
    id === undefined ||
    ingredientId === undefined ||
    ingredientName === undefined ||
    originalUnit === undefined ||
    unitCode === undefined ||
    amount === undefined ||
    (unitCode !== null && !/^[a-z0-9_-]+$/i.test(unitCode))
  )
    return;
  return {
    id,
    rawText,
    ingredientId,
    ingredientName,
    originalUnit,
    unitCode: unitCode?.toLowerCase() ?? null,
    amount,
  };
}

function orderedLines<T>(
  value: unknown,
  maxLines: number,
  parse: (input: unknown) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxLines)
    return;
  const lines: T[] = [];
  for (const input of value) {
    const line = parse(input);
    if (line === undefined) return;
    lines.push(line);
  }
  return lines;
}

function optionalHttpUrl(input: unknown): string | null | undefined {
  const text = optionalText(input, 2048);
  if (!text) return text;
  try {
    const url = new URL(text);
    if (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.hostname &&
      !url.username &&
      !url.password
    )
      return url.href.length <= 2048 ? url.href : undefined;
  } catch {
    return;
  }
}

export function parseManualRecipe(input: unknown): ManualRecipeInput | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (Object.keys(input).some((key) => !inputKeys.has(key))) return null;
  const data = input as Record<string, unknown>;
  const title = boundedText(data.title, 160);
  const ingredients = orderedLines(data.ingredients, 50, parseIngredient);
  const steps = orderedLines(data.steps, 50, (step) => boundedText(step, 1500));
  const notes = optionalText(data.notes, 3000);
  if (!title || !ingredients || !steps || notes === undefined) return null;

  const yieldText = optionalText(data.yieldText, 160);
  const sourceUrl = optionalHttpUrl(data.sourceUrl);
  const sourceDescription = optionalText(data.sourceDescription, 500);
  if (
    yieldText === undefined ||
    sourceUrl === undefined ||
    sourceDescription === undefined
  )
    return null;

  const tags =
    Array.isArray(data.tags) && data.tags.length === 0
      ? []
      : orderedLines(data.tags, 20, (tag) => boundedText(tag, 80));
  if (data.tags !== undefined && !tags) return null;
  const seenTags = new Set<string>();
  const uniqueTags = tags?.filter((tag) => {
    const key = tag.toLowerCase();
    if (seenTags.has(key)) return false;
    seenTags.add(key);
    return true;
  });
  const ids = ingredients.flatMap((line) => (line.id ? [line.id] : []));
  if (new Set(ids).size !== ids.length) return null;
  return {
    title,
    ingredients,
    steps,
    notes,
    ...(data.yieldText !== undefined ? { yieldText } : {}),
    ...(data.sourceUrl !== undefined ? { sourceUrl } : {}),
    ...(data.sourceDescription !== undefined ? { sourceDescription } : {}),
    ...(uniqueTags !== undefined ? { tags: uniqueTags } : {}),
  };
}

export class InvalidRecipeLineError extends Error {}

async function lockHouseholdMembership(
  client: PoolClient,
  member: AuthorizedMember,
) {
  await client.query('SELECT id FROM household WHERE id = $1 FOR UPDATE', [
    member.householdId,
  ]);
  const access = await client.query(
    `SELECT 1 FROM household_member
      WHERE household_id = $1 AND person_id = $2 AND revoked_at IS NULL
      FOR SHARE`,
    [member.householdId, member.personId],
  );
  return access.rowCount === 1;
}

async function resolveIngredient(
  client: PoolClient,
  householdId: string,
  line: IngredientInput,
): Promise<string | null> {
  if (line.ingredientName) {
    const name = line.ingredientName.normalize('NFC');
    const key = name.toLowerCase().normalize('NFC');
    const found = await client.query<{ id: string }>(
      'SELECT id FROM ingredients WHERE household_id = $1 AND normalized_key = $2',
      [householdId, key],
    );
    if (found.rows[0]) return found.rows[0].id;
    const inserted = await client.query<{ id: string }>(
      'INSERT INTO ingredients (household_id, normalized_key, name) VALUES ($1, $2, $3) RETURNING id',
      [householdId, key, name],
    );
    return inserted.rows[0].id;
  }
  if (!line.ingredientId) return null;
  const found = await client.query(
    'SELECT 1 FROM ingredients WHERE household_id = $1 AND id = $2',
    [householdId, line.ingredientId],
  );
  if (!found.rowCount) throw new InvalidRecipeLineError();
  return line.ingredientId;
}

async function writeRecipeContent(
  client: PoolClient,
  householdId: string,
  recipeId: string,
  revision: number,
  input: ManualRecipeInput,
  effectiveAt: string,
): Promise<void> {
  await client.query(
    `INSERT INTO recipe_revisions
       (household_id, recipe_id, version, title, notes, yield_text, tags, source_url, source_description, created_at)
     SELECT $1, $2, $3, $4, $5,
            CASE WHEN $7::boolean THEN $8::text ELSE prior.yield_text END,
            COALESCE($9::text[], prior.tags, '{}'),
            CASE WHEN $10::boolean THEN $11::text ELSE prior.source_url END,
            CASE WHEN $12::boolean THEN $13::text ELSE prior.source_description END,
            $6::timestamptz
       FROM (SELECT 1) stub
       LEFT JOIN recipe_revisions prior
         ON prior.household_id = $1 AND prior.recipe_id = $2 AND prior.version = $3 - 1`,
    [
      householdId,
      recipeId,
      revision,
      input.title,
      input.notes,
      effectiveAt,
      input.yieldText !== undefined,
      input.yieldText ?? null,
      input.tags ?? null,
      input.sourceUrl !== undefined,
      input.sourceUrl ?? null,
      input.sourceDescription !== undefined,
      input.sourceDescription ?? null,
    ],
  );

  for (const [index, line] of input.ingredients.entries()) {
    const ingredientId = await resolveIngredient(client, householdId, line);
    await client.query(
      `INSERT INTO recipe_ingredient_lines
         (household_id, recipe_id, version, line_id, position, raw_text, ingredient_id,
          quantity_numerator, quantity_denominator, original_unit, unit_code, prep_note)
       SELECT $1, $2, $3, COALESCE($4::uuid, gen_random_uuid()), $5, $6, $7, $8, $9, $10, $11,
              prior.prep_note
         FROM (SELECT 1) stub
         LEFT JOIN recipe_ingredient_lines prior
           ON prior.household_id = $1 AND prior.recipe_id = $2 AND prior.version = $3 - 1
          AND prior.line_id = $4`,
      [
        householdId,
        recipeId,
        revision,
        line.id,
        index + 1,
        line.rawText,
        ingredientId,
        line.amount?.numerator ?? null,
        line.amount?.denominator ?? null,
        line.originalUnit,
        line.unitCode,
      ],
    );
  }

  await client.query(
    `INSERT INTO recipe_steps (household_id, recipe_id, version, position, instruction)
     SELECT $1, $2, $3, line.position::integer, line.value
       FROM unnest($4::text[]) WITH ORDINALITY AS line(value, position)`,
    [householdId, recipeId, revision, input.steps],
  );
}

async function editEffectiveAt(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ instant: string }>(
    'SELECT statement_timestamp()::text AS instant',
  );
  return rows[0].instant;
}

/** Return null if the member was revoked since the route's session check. */
export async function createHouseholdRecipe(
  pool: Pool,
  member: AuthorizedMember,
  input: ManualRecipeInput,
): Promise<RecipeDetail | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await lockHouseholdMembership(client, member))) {
      await client.query('ROLLBACK');
      return null;
    }
    if (input.ingredients.some((line) => line.id !== null))
      throw new InvalidRecipeLineError();
    const recipe = await client.query<{ id: string }>(
      'INSERT INTO recipes (household_id) VALUES ($1) RETURNING id',
      [member.householdId],
    );
    await writeRecipeContent(
      client,
      member.householdId,
      recipe.rows[0].id,
      1,
      input,
      await editEffectiveAt(client),
    );
    const result = await getHouseholdRecipe(client, member, recipe.rows[0].id);
    if (!result) throw new Error('Created recipe could not be reloaded');
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

export async function getHouseholdRecipe(
  db: Queryable,
  member: AuthorizedMember,
  recipeId: string,
): Promise<RecipeDetail | null> {
  const { rows } = await db.query<RecipeDetail>(
    `SELECT recipe.id, revision.title, revision.notes, revision.tags, recipe.current_version AS revision,
            recipe.archived_at IS NOT NULL AS archived,
            revision.yield_text AS "yieldText", revision.source_url AS "sourceUrl",
            revision.source_description AS "sourceDescription",
            COALESCE(lines.ingredients, '[]'::jsonb) AS ingredients,
            COALESCE(steps.steps, '[]'::jsonb) AS steps
      FROM recipes recipe
      JOIN recipe_revisions revision
        ON revision.household_id = recipe.household_id
       AND revision.recipe_id = recipe.id AND revision.version = recipe.current_version
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object(
          'id', line.line_id, 'rawText', line.raw_text,
          'ingredientId', line.ingredient_id, 'ingredientName', ingredient.name,
          'originalUnit', line.original_unit, 'unitCode', line.unit_code,
          'amount', CASE WHEN line.quantity_numerator IS NULL THEN NULL ELSE
            jsonb_build_object('numerator', line.quantity_numerator::text,
                               'denominator', line.quantity_denominator::text) END
        ) ORDER BY line.position) AS ingredients
        FROM recipe_ingredient_lines line
        LEFT JOIN ingredients ingredient
          ON ingredient.household_id = line.household_id AND ingredient.id = line.ingredient_id
        WHERE line.household_id = revision.household_id AND line.recipe_id = revision.recipe_id
          AND line.version = revision.version
      ) lines ON true
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(step.instruction ORDER BY step.position) AS steps
        FROM recipe_steps step
        WHERE step.household_id = revision.household_id AND step.recipe_id = revision.recipe_id
          AND step.version = revision.version
      ) steps ON true
      WHERE recipe.household_id = $1 AND recipe.id = $2
        AND EXISTS (
          SELECT 1 FROM household_member member
           WHERE member.household_id = $1 AND member.person_id = $3
             AND member.revoked_at IS NULL
        )`,
    [member.householdId, recipeId, member.personId],
  );
  return rows[0] ?? null;
}

export function getRecipeETag(
  recipe: Pick<RecipeDetail, 'id' | 'revision' | 'archived'>,
) {
  return revisionTag(
    'recipe',
    recipe.archived ? `${recipe.id}-archived` : recipe.id,
    recipe.revision,
  );
}

type PatchRecipe = ManualRecipeInput | { status: 'archived' };

export function parseRecipePatch(input: unknown): PatchRecipe | null {
  if (
    input &&
    typeof input === 'object' &&
    Object.keys(input).length === 1 &&
    'status' in input &&
    input.status === 'archived'
  )
    return { status: 'archived' };
  return parseManualRecipe(input);
}

export type RecipePatchResult =
  | { kind: 'ok'; recipe: RecipeDetail }
  | { kind: 'forbidden' | 'not-found' | 'archived' }
  | { kind: 'precondition'; error: Exclude<Precondition, { ok: true }> };

async function bumpEditablePlans(
  client: PoolClient,
  householdId: string,
  recipeId: string,
  effectiveAt: string,
) {
  const { rows } = await client.query<{ id: string; finalized: boolean }>(
    `UPDATE week_plans plan SET revision = plan.revision + 1
       WHERE plan.household_id = $1 AND plan.editable_until > $3::timestamptz
         AND EXISTS (
           SELECT 1 FROM plan_slots slot
            WHERE slot.household_id = plan.household_id AND slot.plan_id = plan.id
              AND slot.recipe_id = $2
         )
       RETURNING plan.id, plan.finalized_at IS NOT NULL AS finalized`,
    [householdId, recipeId, effectiveAt],
  );
  return rows;
}

export async function patchHouseholdRecipe(
  pool: Pool,
  member: AuthorizedMember,
  recipeId: string,
  ifMatch: string | null,
  input: PatchRecipe,
): Promise<RecipePatchResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await lockHouseholdMembership(client, member))) {
      await client.query('ROLLBACK');
      return { kind: 'forbidden' };
    }
    const current = await getHouseholdRecipe(client, member, recipeId);
    if (!current) {
      await client.query('ROLLBACK');
      return { kind: 'not-found' };
    }
    const precondition = requireRevision(ifMatch, getRecipeETag(current));
    if (!precondition.ok) {
      await client.query('ROLLBACK');
      return { kind: 'precondition', error: precondition };
    }

    // Every affected week uses the same post-lock instant, including at Monday midnight.
    const effectiveAt = await editEffectiveAt(client);
    if ('status' in input) {
      if (!current.archived) {
        await client.query(
          'UPDATE recipes SET archived_at = $3::timestamptz WHERE household_id = $1 AND id = $2',
          [member.householdId, recipeId, effectiveAt],
        );
        // The editable week DTO includes whether its selected recipe is archived.
        await bumpEditablePlans(
          client,
          member.householdId,
          recipeId,
          effectiveAt,
        );
      }
    } else {
      if (current.archived) {
        await client.query('ROLLBACK');
        return { kind: 'archived' };
      }

      const knownLineIds = new Set(current.ingredients.map((line) => line.id));
      if (
        input.ingredients.some((line) => line.id && !knownLineIds.has(line.id))
      )
        throw new InvalidRecipeLineError();
      const version = current.revision + 1;
      await writeRecipeContent(
        client,
        member.householdId,
        recipeId,
        version,
        input,
        effectiveAt,
      );
      await client.query(
        'UPDATE recipes SET current_version = $3 WHERE household_id = $1 AND id = $2',
        [member.householdId, recipeId, version],
      );
      const plans = await bumpEditablePlans(
        client,
        member.householdId,
        recipeId,
        effectiveAt,
      );
      for (const plan of plans) {
        await client.query(
          `UPDATE plan_slots SET recipe_version = $4
             WHERE household_id = $1 AND plan_id = $2 AND recipe_id = $3`,
          [member.householdId, plan.id, recipeId, version],
        );
        if (plan.finalized)
          await reconcileShoppingList(client, member.householdId, plan.id);
      }
    }
    const recipe = await getHouseholdRecipe(client, member, recipeId);
    if (!recipe) throw new Error('Saved recipe could not be reloaded');
    await client.query('COMMIT');
    return { kind: 'ok', recipe };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export type RecipeRatings = {
  adult: number | null;
  kids: boolean | null;
  revision: number;
};

type RatingChanges = Partial<Pick<RecipeRatings, 'adult' | 'kids'>>;

export function parseRatingChanges(input: unknown): RatingChanges | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const values = input as Record<string, unknown>;
  const keys = Object.keys(values);
  if (
    keys.length === 0 ||
    keys.some((key) => key !== 'adult' && key !== 'kids')
  )
    return null;
  const result: RatingChanges = {};
  if (Object.hasOwn(values, 'adult')) {
    const adult = values.adult;
    if (
      adult !== null &&
      (typeof adult !== 'number' ||
        !Number.isInteger(adult) ||
        adult < 1 ||
        adult > 5)
    )
      return null;
    result.adult = adult;
  }
  if (Object.hasOwn(values, 'kids')) {
    const kids = values.kids;
    if (kids !== null && typeof kids !== 'boolean') return null;
    result.kids = kids;
  }
  return result;
}

export function getRatingETag(recipeId: string, revision: number) {
  return revisionTag('recipe', `${recipeId.toLowerCase()}-rating`, revision);
}

type RatingRow = RecipeRatings & { archived: boolean };

async function recipeRatingRow(
  db: Queryable,
  member: AuthorizedMember,
  recipeId: string,
): Promise<RatingRow | null> {
  const { rows } = await db.query<RatingRow>(
    `SELECT ratings.adult, ratings.kids, COALESCE(ratings.revision, 0) AS revision,
            recipe.archived_at IS NOT NULL AS archived
       FROM recipes recipe
       LEFT JOIN recipe_ratings ratings
         ON ratings.household_id = recipe.household_id AND ratings.recipe_id = recipe.id
      WHERE recipe.household_id = $1 AND recipe.id = $2
        AND EXISTS (
          SELECT 1 FROM household_member member
           WHERE member.household_id = $1 AND member.person_id = $3
             AND member.revoked_at IS NULL
        )`,
    [member.householdId, recipeId, member.personId],
  );
  return rows[0] ?? null;
}

export async function getRecipeRatings(
  db: Queryable,
  member: AuthorizedMember,
  recipeId: string,
): Promise<RecipeRatings | null> {
  const row = await recipeRatingRow(db, member, recipeId);
  return row
    ? { adult: row.adult, kids: row.kids, revision: row.revision }
    : null;
}

type RatingPatchResult =
  | { kind: 'ok'; ratings: RecipeRatings }
  | { kind: 'forbidden' | 'not-found' | 'archived' }
  | { kind: 'precondition'; error: Exclude<Precondition, { ok: true }> };

export async function patchRecipeRatings(
  pool: Pool,
  member: AuthorizedMember,
  recipeId: string,
  ifMatch: string | null,
  changes: RatingChanges,
): Promise<RatingPatchResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await lockHouseholdMembership(client, member))) {
      await client.query('ROLLBACK');
      return { kind: 'forbidden' };
    }
    const row = await recipeRatingRow(client, member, recipeId);
    if (!row || row.archived) {
      await client.query('ROLLBACK');
      return { kind: row ? 'archived' : 'not-found' };
    }
    const precondition = requireRevision(
      ifMatch,
      getRatingETag(recipeId, row.revision),
    );
    if (!precondition.ok) {
      await client.query('ROLLBACK');
      return { kind: 'precondition', error: precondition };
    }
    const adult = changes.adult === undefined ? row.adult : changes.adult;
    const kids = changes.kids === undefined ? row.kids : changes.kids;
    let ratings: RecipeRatings = {
      adult: row.adult,
      kids: row.kids,
      revision: row.revision,
    };
    if (adult !== row.adult || kids !== row.kids) {
      const { rows } = await client.query<RecipeRatings>(
        `INSERT INTO recipe_ratings (household_id, recipe_id, adult, kids)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (household_id, recipe_id) DO UPDATE
           SET adult = EXCLUDED.adult, kids = EXCLUDED.kids,
               revision = recipe_ratings.revision + 1
         RETURNING adult, kids, revision`,
        [member.householdId, recipeId, adult, kids],
      );
      ratings = rows[0];
    }
    await client.query('COMMIT');
    return { kind: 'ok', ratings };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
