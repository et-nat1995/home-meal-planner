import {
  createHouseholdRecipe,
  getRecipeETag,
  InvalidRecipeLineError,
  listHouseholdRecipes,
  MAX_RECIPE_QUERY_LENGTH,
  parseManualRecipe,
} from '../../../../server/recipes';
import { crash, failure, noStoreHeaders } from '../api-response';
import { accessRequired, readJson, requireMember } from '../request';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const access = await requireMember(request, false);
    if (access instanceof Response) return access;
    const { pool, member } = access;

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
  } catch (error) {
    return crash(
      error,
      'RECIPES_UNAVAILABLE',
      'Stored recipes are temporarily unavailable.',
    );
  }
}

export async function POST(request: Request) {
  try {
    const access = await requireMember(request, true);
    if (access instanceof Response) return access;
    const { pool, member } = access;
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
    if (!recipe) return accessRequired();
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
    return crash(error, 'RECIPE_SAVE_FAILED', 'The recipe could not be saved.');
  }
}
