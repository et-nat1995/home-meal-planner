import {
  getHouseholdRecipe,
  getRecipeETag,
  InvalidRecipeLineError,
  isRecipeUuid,
  parseRecipePatch,
  patchHouseholdRecipe,
} from '../../../../../server/recipes';
import {
  authorizedHousehold,
  failure,
  isConfiguredOrigin,
  noStoreHeaders,
  notAuthorized,
  readJson,
} from '../http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ recipeId: string }> };

function notFound() {
  return failure(404, 'RECIPE_NOT_FOUND', 'Recipe was not found.');
}

function recipeResponse(
  recipe: NonNullable<Awaited<ReturnType<typeof getHouseholdRecipe>>>,
) {
  const etag = getRecipeETag(recipe);
  return Response.json(
    { recipe, etag },
    { headers: { ...noStoreHeaders, ETag: etag } },
  );
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { pool, member } = await authorizedHousehold(request);
    if (!member) return notAuthorized();
    const { recipeId } = await params;
    if (!isRecipeUuid(recipeId)) return notFound();
    const recipe = await getHouseholdRecipe(pool, member, recipeId);
    return recipe ? recipeResponse(recipe) : notFound();
  } catch {
    return failure(
      500,
      'RECIPES_UNAVAILABLE',
      'Stored recipes are temporarily unavailable.',
    );
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    if (!isConfiguredOrigin(request))
      return failure(
        403,
        'INVALID_ORIGIN',
        'Edit recipes from the meal planner website.',
      );
    const { pool, member } = await authorizedHousehold(request);
    if (!member) return notAuthorized();
    const { recipeId } = await params;
    if (!isRecipeUuid(recipeId)) return notFound();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const input = parseRecipePatch(body.data);
    if (!input)
      return failure(
        422,
        'VALIDATION_FAILED',
        'Enter valid recipe content or archive the recipe.',
      );
    const result = await patchHouseholdRecipe(
      pool,
      member,
      recipeId,
      request.headers.get('if-match'),
      input,
    );
    if (result.kind === 'ok') return recipeResponse(result.recipe);
    if (result.kind === 'not-found') return notFound();
    if (result.kind === 'forbidden') return notAuthorized();
    if (result.kind === 'precondition') {
      if (result.error.status === 412) {
        return Response.json(
          {
            error: {
              code: result.error.code,
              message: 'This recipe changed. Reload it before saving.',
              currentETag: result.error.currentETag,
            },
          },
          {
            status: 412,
            headers: { ...noStoreHeaders, ETag: result.error.currentETag },
          },
        );
      }
      return failure(
        result.error.status,
        result.error.code,
        'Send the current recipe ETag in If-Match.',
      );
    }
    return failure(409, 'RECIPE_ARCHIVED', 'Archived recipes are read-only.');
  } catch (error) {
    if (error instanceof InvalidRecipeLineError)
      return failure(
        422,
        'VALIDATION_FAILED',
        'This recipe contains an unknown ingredient or line.',
      );
    return failure(500, 'RECIPE_SAVE_FAILED', 'The recipe could not be saved.');
  }
}
