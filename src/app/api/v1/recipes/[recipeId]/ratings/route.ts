import {
  getRatingETag,
  getRecipeRatings,
  isRecipeUuid,
  parseRatingChanges,
  patchRecipeRatings,
  type RecipeRatings,
} from '../../../../../../server/recipes';
import {
  authorizedHousehold,
  failure,
  isConfiguredOrigin,
  noStoreHeaders,
  notAuthorized,
  readJson,
} from '../../http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ recipeId: string }> };

function notFound() {
  return failure(404, 'RECIPE_NOT_FOUND', 'Recipe was not found.');
}

function ratingResponse(recipeId: string, ratings: RecipeRatings) {
  const etag = getRatingETag(recipeId, ratings.revision);
  return Response.json(
    { ratings, etag },
    {
      headers: { ...noStoreHeaders, ETag: etag },
    },
  );
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { pool, member } = await authorizedHousehold(request);
    if (!member) return notAuthorized();
    const { recipeId } = await params;
    if (!isRecipeUuid(recipeId)) return notFound();
    const ratings = await getRecipeRatings(pool, member, recipeId);
    return ratings ? ratingResponse(recipeId, ratings) : notFound();
  } catch {
    return failure(
      500,
      'RATINGS_UNAVAILABLE',
      'Recipe ratings are temporarily unavailable.',
    );
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    if (!isConfiguredOrigin(request))
      return failure(
        403,
        'INVALID_ORIGIN',
        'Edit ratings from the meal planner website.',
      );
    const { pool, member } = await authorizedHousehold(request);
    if (!member) return notAuthorized();
    const { recipeId } = await params;
    if (!isRecipeUuid(recipeId)) return notFound();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const changes = parseRatingChanges(body.data);
    if (!changes)
      return failure(
        422,
        'VALIDATION_FAILED',
        'Enter an adult rating from 1 to 5 or a kids yes/no rating. Use null to clear one.',
      );
    const result = await patchRecipeRatings(
      pool,
      member,
      recipeId,
      request.headers.get('if-match'),
      changes,
    );
    if (result.kind === 'ok') return ratingResponse(recipeId, result.ratings);
    if (result.kind === 'not-found') return notFound();
    if (result.kind === 'forbidden') return notAuthorized();
    if (result.kind === 'precondition') {
      if (result.error.status === 412)
        return Response.json(
          {
            error: {
              code: result.error.code,
              message: 'These ratings changed. Reload them before saving.',
              currentETag: result.error.currentETag,
            },
          },
          {
            status: 412,
            headers: { ...noStoreHeaders, ETag: result.error.currentETag },
          },
        );
      return failure(
        result.error.status,
        result.error.code,
        'Send the current ratings ETag in If-Match.',
      );
    }
    return failure(
      409,
      'RECIPE_ARCHIVED',
      'Archived recipe ratings are read-only.',
    );
  } catch {
    return failure(
      500,
      'RATINGS_SAVE_FAILED',
      'Recipe ratings could not be saved.',
    );
  }
}
