import type { PoolClient } from 'pg';
import { requireRevision } from '../../../../../../../contracts/revision';
import { getPool } from '../../../../../../../server/db';
import { getAuthorizedHousehold } from '../../../../../../../server/household';
import { getAuth } from '../../../../../../../server/runtime-auth';
import {
  bumpShoppingRevision,
  categories,
  readShoppingList,
  reducedAmount,
  type Amount,
  type Category,
  type Decisions,
  type ShoppingList,
} from '../../../../../../../server/shopping';

import { failure, noStoreHeaders } from '../../../../api-response';

const errorMessages = {
  AUTH_REQUIRED: 'Sign in to view the shopping list.',
  HOUSEHOLD_ACCESS_REQUIRED: 'Household access is required.',
  ORIGIN_NOT_ALLOWED: 'Edit the shopping list from the meal planner website.',
  VALIDATION_FAILED: 'Check the shopping list fields and try again.',
  NOT_FOUND: 'The shopping list or item was not found.',
  JSON_REQUIRED: 'Shopping list changes must be sent as JSON.',
  REQUEST_TOO_LARGE: 'The shopping list change is too large.',
  INVALID_REQUEST: 'The request could not be read. Check the body and headers.',
  ITEM_REVIEW_REQUIRED:
    'Resolve this item’s review before changing its status.',
  NO_PENDING_REVIEW: 'This item no longer has a pending review.',
  WEEK_READ_ONLY: 'This week is read-only.',
  LIST_NOT_FINALIZED: 'Finalize the week before editing its shopping list.',
  PRECONDITION_REQUIRED: 'Send the current shopping list ETag in If-Match.',
  STALE_REVISION: 'This shopping list changed. Reload it before saving.',
} as const;

type Context = { params: Promise<{ monday: string; operation?: string[] }> };
type Obj = Record<string, unknown>;
type PlanState = {
  id: string | null;
  mode: 'draft' | 'historical' | 'finalized';
};
class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: keyof typeof errorMessages,
    readonly etag?: string,
  ) {
    super(errorMessages[code]);
  }
}

export const dynamic = 'force-dynamic';

function result(body: object, status = 200, etag?: string) {
  return Response.json(body, {
    status,
    headers: {
      ...noStoreHeaders,
      ...(etag ? { ETag: etag } : {}),
    },
  });
}
function failureResponse(error: unknown) {
  if (error instanceof RequestError)
    return failure(error.status, error.code, error.message, error.etag);
  console.error(
    'Shopping-list request failed',
    error instanceof Error ? error.name : 'unknown',
  );
  return failure(
    500,
    'INTERNAL_ERROR',
    'The shopping list request could not be completed.',
  );
}
function invalid(): never {
  throw new RequestError(422, 'VALIDATION_FAILED');
}
function notFound(): never {
  throw new RequestError(404, 'NOT_FOUND');
}

function validMonday(monday: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(monday) || monday.startsWith('0000'))
    invalid();
  const date = new Date(`${monday}T00:00:00Z`);
  if (
    Number.isNaN(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== monday ||
    date.getUTCDay() !== 1
  )
    invalid();
}
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function isObject(value: unknown): value is Obj {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
async function bodyOf(request: Request): Promise<Obj> {
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get('content-type') ?? '',
    )
  )
    throw new RequestError(415, 'JSON_REQUIRED');
  if (Number(request.headers.get('content-length')) > 16_384)
    throw new RequestError(413, 'REQUEST_TOO_LARGE');
  let value: unknown;
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 16_384) {
          await reader.cancel();
          throw new RequestError(413, 'REQUEST_TOO_LARGE');
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally {
      reader.releaseLock();
    }
  }
  try {
    value = JSON.parse(text);
  } catch {
    throw new RequestError(400, 'INVALID_REQUEST');
  }
  if (!isObject(value)) invalid();
  return value;
}
function fields(body: Obj, allowed: string[]) {
  if (
    !Object.keys(body).length ||
    Object.keys(body).some((name) => !allowed.includes(name))
  )
    invalid();
}
function parseAmount(value: unknown): Amount | null {
  if (value === null) return null;
  if (!isObject(value)) invalid();
  fields(value, ['numerator', 'denominator']);
  const { numerator, denominator } = value;
  if (
    typeof numerator !== 'string' ||
    typeof denominator !== 'string' ||
    !/^\d{1,12}$/.test(numerator) ||
    !/^\d{1,12}$/.test(denominator) ||
    BigInt(denominator) === 0n
  )
    invalid();
  return reducedAmount(BigInt(numerator), BigInt(denominator));
}
function parseText(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    invalid();
  return value.trim();
}
function parseCategory(value: unknown): Category {
  if (
    typeof value !== 'string' ||
    !(categories as readonly string[]).includes(value)
  )
    invalid();
  return value as Category;
}

async function lookupPlan(
  client: PoolClient,
  householdId: string,
  monday: string,
): Promise<PlanState> {
  const {
    rows: [state],
  } = await client.query<PlanState>(
    `SELECT p.id, CASE
      WHEN clock_timestamp() >= coalesce(p.editable_until,(($2::date+7)::timestamp AT TIME ZONE h.time_zone)) THEN 'historical'
      WHEN p.finalized_at IS NULL THEN 'draft' ELSE 'finalized' END AS mode
     FROM household h LEFT JOIN week_plans p ON p.household_id=h.id AND p.week_start=$2::date
     WHERE h.id=$1`,
    [householdId, monday],
  );
  if (!state) notFound();
  return state;
}

async function authorized(request: Request) {
  const pool = getPool(),
    auth = getAuth();
  const member = await getAuthorizedHousehold(auth, pool, request.headers);
  if (!member) {
    if (await auth.api.getSession({ headers: request.headers }))
      throw new RequestError(403, 'HOUSEHOLD_ACCESS_REQUIRED');
    throw new RequestError(401, 'AUTH_REQUIRED');
  }
  return { pool, member };
}

function ensureOrigin(request: Request) {
  const base = process.env.BETTER_AUTH_URL;
  if (!base || request.headers.get('origin') !== new URL(base).origin)
    throw new RequestError(403, 'ORIGIN_NOT_ALLOWED');
}

async function saveDecisions(
  client: PoolClient,
  scope: [string, string, string],
  body: Obj,
  decisions: Decisions,
  unit: string | null,
) {
  const next = { ...decisions };
  for (const field of ['onHand', 'purchased', 'excluded'] as const) {
    if (field in body) {
      if (typeof body[field] !== 'boolean') invalid();
      next[field] = body[field];
    }
  }
  if ('overrideAmount' in body) {
    next.overrideAmount = parseAmount(body.overrideAmount);
    if (next.overrideAmount && !unit) invalid();
  }
  if ('overrideCategory' in body)
    next.overrideCategory =
      body.overrideCategory === null
        ? null
        : parseCategory(body.overrideCategory);
  if (JSON.stringify(next) === JSON.stringify(decisions)) return false;
  await client.query(
    `INSERT INTO shopping_item_decisions AS existing (household_id,list_id,item_id,on_hand,purchased,excluded,override_numerator,override_denominator,override_category)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (household_id,list_id,item_id) DO UPDATE SET on_hand=excluded.on_hand,purchased=excluded.purchased,
       excluded=excluded.excluded,override_numerator=excluded.override_numerator,override_denominator=excluded.override_denominator,
       override_category=excluded.override_category`,
    [
      ...scope,
      next.onHand,
      next.purchased,
      next.excluded,
      next.overrideAmount?.numerator ?? null,
      next.overrideAmount?.denominator ?? null,
      next.overrideCategory,
    ],
  );
  return true;
}

async function command(
  request: Request,
  client: PoolClient,
  householdId: string,
  list: ShoppingList,
  path: string[],
  body: Obj,
) {
  const [area, id, action] = path;
  const item = list.items.find((one) => one.id === id);
  const scope: [string, string, string] = [householdId, list.id, id];
  const decisionFields = [
    'onHand',
    'purchased',
    'excluded',
    'overrideAmount',
    'overrideCategory',
  ];
  if (
    request.method === 'POST' &&
    area === 'manual-items' &&
    path.length === 1
  ) {
    fields(body, ['label', 'category', 'amount', 'unit']);
    const label = parseText(body.label, 200);
    const category = 'category' in body ? parseCategory(body.category) : 'misc';
    const amount = 'amount' in body ? parseAmount(body.amount) : null;
    const unit =
      'unit' in body && body.unit !== null ? parseText(body.unit, 30) : null;
    await client.query(
      `INSERT INTO shopping_items (household_id,list_id,kind,label,category,quantity_numerator,quantity_denominator,unit_code)
       VALUES ($1,$2,'manual',$3,$4,$5,$6,$7)`,
      [
        householdId,
        list.id,
        label,
        category,
        amount?.numerator ?? null,
        amount?.denominator ?? null,
        unit,
      ],
    );
    return { changed: true, status: 201 };
  }
  if (area === 'manual-items' && path.length === 2 && item?.kind === 'manual') {
    if (request.method === 'DELETE') {
      await client.query(
        "UPDATE shopping_items SET retired_at=clock_timestamp() WHERE household_id=$1 AND list_id=$2 AND id=$3 AND kind='manual'",
        scope,
      );
      return { changed: true, status: 200 };
    }
    if (request.method === 'PATCH') {
      fields(body, [
        'label',
        'category',
        'amount',
        'unit',
        'purchased',
        'onHand',
      ]);
      const label = 'label' in body ? parseText(body.label, 200) : item.label;
      const category =
        'category' in body ? parseCategory(body.category) : item.category;
      const amount = 'amount' in body ? parseAmount(body.amount) : item.amount;
      const unit =
        'unit' in body
          ? body.unit === null
            ? null
            : parseText(body.unit, 30)
          : item.unit;
      const coreChanged =
        label !== item.label ||
        category !== item.category ||
        JSON.stringify(amount) !== JSON.stringify(item.amount) ||
        unit !== item.unit;
      if (coreChanged)
        await client.query(
          `UPDATE shopping_items SET label=$4,category=$5,quantity_numerator=$6,quantity_denominator=$7,unit_code=$8
           WHERE household_id=$1 AND list_id=$2 AND id=$3 AND kind='manual'`,
          [
            ...scope,
            label,
            category,
            amount?.numerator ?? null,
            amount?.denominator ?? null,
            unit,
          ],
        );
      const decisionsChanged = await saveDecisions(
        client,
        scope,
        body,
        item.decisions,
        unit,
      );
      return { changed: coreChanged || decisionsChanged, status: 200 };
    }
  }
  if (
    area === 'items' &&
    path.length === 2 &&
    request.method === 'PATCH' &&
    item
  ) {
    if (item.review) throw new RequestError(409, 'ITEM_REVIEW_REQUIRED');
    fields(
      body,
      item.kind === 'manual' ? ['purchased', 'onHand'] : decisionFields,
    );
    return {
      changed: await saveDecisions(
        client,
        scope,
        body,
        item.decisions,
        item.unit,
      ),
      status: 200,
    };
  }
  if (
    area === 'items' &&
    action === 'resolve' &&
    path.length === 3 &&
    request.method === 'POST' &&
    item
  ) {
    if (!item.review) throw new RequestError(409, 'NO_PENDING_REVIEW');
    if (body.decision === 'accept-current') fields(body, ['decision']);
    else if (body.decision === 'set') {
      fields(body, ['decision', ...decisionFields]);
      if (Object.keys(body).length === 1) invalid();
      await saveDecisions(client, scope, body, item.decisions, item.unit);
    } else invalid();
    await client.query(
      'UPDATE shopping_reviews SET resolved_at=clock_timestamp() WHERE household_id=$1 AND list_id=$2 AND id=$3 AND resolved_at IS NULL',
      [householdId, list.id, item.review.id],
    );
    return { changed: true, status: 200 };
  }
  if (
    area === 'removed-reviews' &&
    action === 'acknowledge' &&
    path.length === 3 &&
    request.method === 'POST' &&
    list.removedReviews.some((r) => r.id === id)
  ) {
    await client.query(
      'UPDATE shopping_reviews SET resolved_at=clock_timestamp() WHERE household_id=$1 AND list_id=$2 AND id=$3 AND resolved_at IS NULL',
      scope,
    );
    return { changed: true, status: 200 };
  }
  return notFound();
}

export async function GET(request: Request, context: Context) {
  try {
    const { monday, operation } = await context.params;
    const { pool, member } = await authorized(request);
    validMonday(monday);
    if (operation?.length) notFound();
    const client = await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const plan = await lookupPlan(client, member.householdId, monday);
      const list =
        plan.mode === 'finalized' && plan.id
          ? await readShoppingList(client, member.householdId, plan.id)
          : undefined;
      if (plan.mode === 'finalized' && !list)
        throw new Error('Finalized plan has no list');
      await client.query('COMMIT');
      return result(
        list ? { mode: plan.mode, list } : { mode: plan.mode },
        200,
        list?.revision,
      );
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    return failureResponse(error);
  }
}

async function write(request: Request, context: Context) {
  try {
    ensureOrigin(request);
    const { monday, operation } = await context.params;
    const { pool, member } = await authorized(request);
    validMonday(monday);
    if (!operation?.length || (operation[1] && !idPattern.test(operation[1])))
      notFound();
    const hasCommandBody =
      request.method === 'PATCH' ||
      (request.method === 'POST' && operation[0] !== 'removed-reviews');
    const body = hasCommandBody ? await bodyOf(request) : {};
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { householdId, personId } = member;
      await client.query('SELECT id FROM household WHERE id=$1 FOR UPDATE', [
        householdId,
      ]);
      const stillAuthorized = await client.query(
        'SELECT 1 FROM household_member WHERE household_id=$1 AND person_id=$2 AND revoked_at IS NULL',
        [householdId, personId],
      );
      if (!stillAuthorized.rowCount)
        throw new RequestError(403, 'HOUSEHOLD_ACCESS_REQUIRED');
      const plan = await lookupPlan(client, householdId, monday);
      if (plan.mode === 'historical')
        throw new RequestError(409, 'WEEK_READ_ONLY');
      if (plan.mode !== 'finalized' || !plan.id)
        throw new RequestError(409, 'LIST_NOT_FINALIZED');
      const list = await readShoppingList(client, householdId, plan.id);
      if (!list) throw new Error('Finalized plan has no list');
      const precondition = requireRevision(
        request.headers.get('if-match'),
        list.revision,
      );
      if (!precondition.ok)
        throw new RequestError(
          precondition.status,
          precondition.code,
          'currentETag' in precondition ? precondition.currentETag : undefined,
        );
      const mutation = await command(
        request,
        client,
        householdId,
        list,
        operation,
        body,
      );
      let updated = list;
      if (mutation.changed) {
        await bumpShoppingRevision(client, householdId, list.id);
        updated = (await readShoppingList(client, householdId, plan.id))!;
      }
      await client.query('COMMIT');
      return result({ list: updated }, mutation.status, updated.revision);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    return failureResponse(error);
  }
}
export const POST = write;
export const PATCH = write;
export const DELETE = write;
