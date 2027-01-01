# First-slice API contract

**Status:** Proposed implementation contract for [backlog item 2](BACKLOG.md). The historical cutoff and [shopping reconciliation](adr/0004-shopping-list-reconciliation.md) are accepted policy; list scope, archive behavior and stale-edit recovery below are proposed for review.

## Boundaries and conventions

- Use same-origin Next.js Route Handlers under `/api/v1`. Handlers authenticate, resolve the active household membership server-side, validate inputs, call domain services and serialize results. Server-rendered pages call the same services directly, not over HTTP. Browser code never accesses PostgreSQL.
- Require membership for every private operation. Return `401` for no valid session, `403` for a valid session without a permitted membership, and `404` for unknown or inaccessible resources inside the selected household. Never accept a household ID from a mutation body. Responses are `Cache-Control: private, no-store`. Cookie-backed mutations require same-origin/CSRF protections.
- Use ISO calendar dates for week keys and meal dates, ISO timestamps for instants, and opaque IDs for entities. A week key must be a Monday in the household calendar; a valid but unsupported slot (e.g. Saturday dinner) returns `422`. Serialize quantities as exact rational strings such as `{ "numerator": "3", "denominator": "2" }`; quantities that cannot be parsed have `amount: null` and their original text. No JavaScript floating-point arithmetic for aggregation.
- A recipe, plan and finalized shopping list each has an opaque strong ETag. Read endpoints return the tag and a revision in their own DTO. Require `If-Match` on commands against an existing aggregate; a slot edit or finalization checks the plan tag, and a list edit or review checks the list tag. Creating new recipes does not need a tag. A virtual empty week has a defined synthetic tag; create/lock its unique database row before comparing it on its first write. The tag includes the aggregate identity and revision; the following examples abbreviate tags for readability. The API accepts a single strong tag, not a weak tag, wildcard, or list. An empty slot deletion may be a no-op. Never change a revision on an identical retry that changes no data.
- `428 PRECONDITION_REQUIRED`: missing required tag. `412 STALE_REVISION`: tag is no longer current; provide the current tag after authorizing the caller. `409 WEEK_READ_ONLY`: cutoff reached. `409 LIST_NOT_FINALIZED`: an attempt to edit a draft list. `409 ITEM_REVIEW_REQUIRED`: use the review resolution command rather than applying active decisions on a pending item. `400 INVALID_REQUEST`: malformed JSON/headers. `422 VALIDATION_FAILED`: well-formed but invalid fields or values.
- Recipe, ratings, week and shopping-list errors share `{ error: { code, message, currentRevision? } }`. When supplied, `currentRevision` is the same opaque strong tag as the response ETag, including its quotes.
- The UI preserves the unsaved form on a stale response, fetches latest state, shows changed values and allows an explicit reapply or discard. It must not automatically replay a stale mutation. If a stale list item was retired in a merge/split, show successor/context from the refreshed list, never assume that the intent can be applied to a successor.

## Route matrix

Paths in the table are relative to `/api/v1`. Lists and plans share the local Monday key; opaque IDs are validated against the parent resource.

| Method and path | Request / behavior | Response |
| --- | --- | --- |
| `GET /session` | Read authenticated user and household display settings. Authentication sign-in/sign-out lives under the selected auth framework, not this domain endpoint. | `200` user and household timezone |
| `GET /recipes?q=` | Search title or tag within active private recipes, up to 500; archived records remain available by id. | `200` recipe summaries and `hasMore` |
| `POST /recipes` | Title, ordered ingredients and steps, optional source reference. Ingredient lines carry original text, optional exact amount, unit and confirmed canonical identity. | `201`, Location header, recipe and tag |
| `GET /recipes/{recipeId}` | Current revision, including archived content if permitted. | `200` recipe detail and tag |
| `PATCH /recipes/{recipeId}` | Save changes against the current revision; existing ingredient lines retain opaque IDs across reorder and edits. Archive through `status: "archived"`; keep existing plans readable. Do not offer hard delete or new assignment of archived recipes. | `200` saved recipe and tag |
| `GET/PATCH /recipes/{recipeId}/ratings` | Read or update optional collective adult score and kids yes/no. PATCH takes its own rating ETag; unknown stays null. | `200` ratings and ETag |
| `POST /weeks/{monday}/suggestions` | Fill only untouched Monday–Thursday slots using the current plan ETag. Never overwrites a finalized plan, explicit clears or saved dinners. | `200` canonical week and ETag |
| `GET /weeks/{monday}` | Read seven local days, including four editable dinner slots before cutoff. Do not create a row on read. Historical responses resolve pinned recipe content as of cutoff, not current library state. | `200` plan, mode, cutoff, action flags and plan tag |
| `PUT /weeks/{monday}/slots/{date}/dinner` | Replace one slot with a recipe reference or a free-form note. Use entered recipe amounts without scaling. Free-form notes make no contributions. | `200` plan and plan tag; affected list revision if applicable |
| `DELETE /weeks/{monday}/slots/{date}/dinner` | Clear the slot; respect week cutoff and plan revision. | `200` canonical plan with affected list revision if applicable |
| `POST /weeks/{monday}/finalize` | Explicit action. Check the plan tag and cutoff, and create exactly one persisted list in the same transaction. An already-finalized plan is not regenerated by duplicate command; stale retry refreshes and sees finalized state. Finalization does not make a week read-only. | `200` canonical plan and finalized list, including both revisions |
| `GET /weeks/{monday}/shopping-list` | Finalized week returns durable list state; draft may return a preview with no durable IDs or writes; historical returns an unavailable mode. Never create a list on read. | `200` discriminated mode and, when finalized, list tag |
| `POST /weeks/{monday}/shopping-list/manual-items` | Add a manual label, optional exact quantity/unit and category; no automatic merge with calculated entries. | `201` canonical list and tag |
| `PATCH /weeks/{monday}/shopping-list/manual-items/{id}`; `DELETE` same path | Update manual item fields including on-hand/purchased states, or remove it. | `200` canonical list and tag |
| `PATCH /weeks/{monday}/shopping-list/items/{id}` | Change active on-hand, purchased, excluded, category override or absolute quantity override for calculated items not in review. These are distinct fields. Omitted means unchanged; null clears a nullable override. Quantity override must be nonnegative, in the item's unit, and does not mutate the underlying contributions. A category override is also remembered as the ingredient's category for later lists. | `200` canonical list and tag |
| `POST /weeks/{monday}/shopping-list/items/{id}/resolve` | Accept current calculation or explicitly set decisions against the displayed current list revision. Clears only this successor's review. | `200` canonical list and tag |
| `POST /weeks/{monday}/shopping-list/removed-reviews/{id}/acknowledge` | Acknowledge a removed requirement separately; never restore its retired ID. | `200` canonical list and tag |

Calendar labels are included in the week response. Scheduled drafts use the operator CLI; there is no public publishing, import, or pantry route. No client-triggered recalculation endpoint: the server reconciles as part of the relevant writes.

## Worked requests and responses

```http
PUT /api/v1/weeks/2026-12-07/slots/2026-12-08/dinner
Content-Type: application/json
If-Match: "plan-2"

{"kind":"recipe","recipeId":"rec_42"}
```

The alternative request body is `{"kind":"note","text":"Leftovers"}`. A successful response returns the **plan resource**; this example omits the other six days for brevity:

```json
{
  "weekStart": "2026-12-07",
  "timeZone": "America/Phoenix",
  "historicalAt": "2026-12-14T07:00:00Z",
  "mode": "finalized",
  "revision": "plan-3",
  "canEdit": true,
  "days": [
    {
      "date": "2026-12-08",
      "dinner": {"kind": "recipe", "recipeId": "rec_42", "recipeRevisionId": "revr_8", "title": "Pasta"}
    }
  ],
  "shoppingListRevision": "list-5"
}
```

`ETag: "plan-3"` is also returned. If editing another screen caused revision 3 before the request, the server responds `412`, current `ETag: "plan-3"`:

```json
{"error":{"code":"STALE_REVISION","message":"This plan changed. Reload it before saving.","currentRevision":"\"plan-3\""}}
```

A finalized list item contains opaque `id`, `kind` (calculated or manual), display label, calculated amount and unit where known, applicable category, provenance lines (date, slot, recipe revision, ingredient line ID, original text and amount), active decisions, and review context (if any). Prior decisions are shown as inactive context, not prefilled as active toggles. The list also has independent `removedReviews`. Example command to resolve a recalculated requirement without reapplying previous decisions:

```http
POST /api/v1/weeks/2026-12-07/shopping-list/items/item_A/resolve
Content-Type: application/json
If-Match: "list-5"

{"decision":"accept-current"}
```

To apply a new decision during review, use e.g. `{"decision":"set","onHand":true}`. The same list tag applies to either household member; a recalculation or another member editing the list bumps it and rejects the older resolution.

## Transaction and UI integration

- Use an atomic authoritative cutoff check on the database clock after write locks are acquired. For the initial two-user scale, a single per-household transaction lock is an acceptable simple starting point; hold it only for bounded database operations, never external calls. Plan edit/finalization, relevant recipe revision edits, list reconciliation, group identity changes, version bumps and review writes commit together. Bump affected plan tags when a linked recipe changes a plan's returned content even if its slots did not change.
- Historical weeks reject edits without relying on a scheduled midnight job. Use immutable recipe revisions effective before the persisted cutoff; later archive or edit must not rewrite a historical meal. See the [data model](MONOLITH.md#data-model-and-integrity) and the proposed timezone-change rule.
- Proposed scope: store one editable list per finalized, nonhistorical week; only the selected week is shown. Drafts, if shown at all, have a read-only, clearly labeled preview. Past plans remain accessible but shopping-list history is outside first-slice scope. Do not automatically purge anything until retention policy is reviewed.
- Screens use the recipe collection/detail, week DTO and list DTO respectively. The client can optimistically toggle non-conflicting display state only if it restores the last confirmed result on failure; recipe/plan writes and review resolution should use the canonical response. Mark list requests refreshing after a plan change and refetch by its returned revision. On disconnect display saved vs unsaved state; do not promise offline edits or persistence.

## Acceptance checks

| Scenario | Expected outcome |
| --- | --- |
| Two members load the same week and edit one slot | First valid write succeeds; the stale member sees a conflict with unsaved input intact. |
| Two members create the same previously empty week | Exactly one stored week; stale tag is not silently accepted after both race. |
| Finalize twice, or lose the first response | No duplicate list. Retrying stale input returns stale; refresh reflects success. |
| Change a recipe used by two editable finalized weeks | Both relevant lists reconcile in the same transaction and related revisions change; unrelated week remains unchanged. |
| Inject a database failure during reconciliation | Recipe/plan, list, and revisions remain unchanged. |
| Check immediately before and at following Monday midnight | Editable before cutoff, read-only at cutoff, with correct historical recipe after later changes. |
| Combine 1 cup and ½ cup; add 100 g or ambiguous “to taste” | Exact 1½ cups with two sources; incompatible and ambiguous entries remain separate. |
| Change a checked item, then revert without resolving | Prior purchase remains visible but inactive, review stays pending, manual items are unchanged. |
| Merge, split, or remove a contribution | Predecessor IDs retire as specified in ADR-0004. Successor reviews resolve independently; removal has no zero-quantity item. |
| Reconcile while another member views a review | Old review resolution fails stale; refreshed review preserves context. |
| Attempt changes under another household, revoked session or cross-origin request | Request fails without leaking private records or causing a mutation. |
| Manually add an item, reload on phone, and re-open the same week | Persisted state and item provenance render correctly; a draft cannot edit an actual list. |

The dependency-free revision helper is in `src/contracts/revision.ts`; run `npm test` on Node 24. It does not perform authorization or database locking; those checks belong in the route/service boundary.
