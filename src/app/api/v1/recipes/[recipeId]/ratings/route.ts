import {
  getRatingETag,
  getRecipeRatings,
  isRecipeUuid,
  parseRatingChanges,
  patchRecipeRatings,
  type RecipeRatings,
} from '../../../../../../server/recipes';
import { crash, failure, noStoreHeaders } from '../../../api-response';
import { accessRequired, readJson, requireMember } from '../../../request';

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
    const access = await requireMember(request, false);
    if (access instanceof Response) return access;
    const { pool, member } = access;
    const { recipeId } = await params;
    if (!isRecipeUuid(recipeId)) return notFound();
    const ratings = await getRecipeRatings(pool, member, recipeId);
    return ratings ? ratingResponse(recipeId, ratings) : notFound();
  } catch (error) {
    return crash(
      error,
      'RATINGS_UNAVAILABLE',
      'Recipe ratings are temporarily unavailable.',
    );
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const access = await requireMember(request, true);
    if (access instanceof Response) return access;
    const { pool, member } = access;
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
    if (result.kind === 'forbidden') return accessRequired();
    if (result.kind === 'precondition') {
      if (result.error.status === 412)
        return failure(
          412,
          result.error.code,
          'These ratings changed. Reload them before saving.',
          result.error.currentETag,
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
  } catch (error) {
    return crash(
      error,
      'RATINGS_SAVE_FAILED',
      'Recipe ratings could not be saved.',
    );
  }
}
