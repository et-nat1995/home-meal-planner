import {
  createHouseholdRecipe,
  getRecipeETag,
  InvalidRecipeLineError,
  listHouseholdRecipes,
  MAX_RECIPE_QUERY_LENGTH,
  parseManualRecipe,
} from '../../../../server/recipes';
import {
  authorizedHousehold,
  failure,
  isConfiguredOrigin,
  noStoreHeaders,
  notAuthorized,
  readJson,
} from '../request';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { pool, member } = await authorizedHousehold(request);
    if (!member) return notAuthorized();

    const query = new URL(request.url).searchParams.get('q')?.trim() ?? '';
    if (query.length > MAX_RECIPE_QUERY_LENGTH || query.includes('\0')) {
      return failure(
        422,
        'VALIDATION_FAILED',
        'Enter a shorter, valid recipe search.',
      );
    }
    return Response.json(await listHouseholdRecipes(pool, member, query), {
      headers: noStoreHeaders,
    });
  } catch {
    return failure(
      500,
      'RECIPES_UNAVAILABLE',
      'Stored recipes are temporarily unavailable.',
    );
  }
}

export async function POST(request: Request) {
  try {
    if (!isConfiguredOrigin(request))
      return failure(
        403,
        'INVALID_ORIGIN',
        'Create recipes from the meal planner website.',
      );
    const { pool, member } = await authorizedHousehold(request);
    if (!member) return notAuthorized();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const input = parseManualRecipe(body.data);
    if (!input)
      return failure(
        422,
        'VALIDATION_FAILED',
        'Enter a title, one or more ingredient lines, and one or more steps within the form limits.',
      );
    const recipe = await createHouseholdRecipe(pool, member, input);
    if (!recipe) return notAuthorized();
    return Response.json(
      { recipe },
      {
        headers: {
          ...noStoreHeaders,
          ETag: getRecipeETag({ ...recipe, archived: false }),
          Location: `/api/v1/recipes/${recipe.id}`,
        },
        status: 201,
      },
    );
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
