import { fillDraftSuggestions } from '../../../../../../server/suggestions';
import { handleWeek } from '../week-http';

export async function POST(
  request: Request,
  context: { params: Promise<{ monday: string }> },
) {
  const { monday } = await context.params;
  return handleWeek(request, true, (pool, member) =>
    fillDraftSuggestions(pool, member, monday, request.headers.get('if-match')),
  );
}
