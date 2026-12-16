import { finalizeWeek } from '../../../../../../server/weeks';
import { handleWeek } from '../week-http';

export async function POST(
  request: Request,
  context: { params: Promise<{ monday: string }> },
) {
  const { monday } = await context.params;
  return handleWeek(request, true, (pool, member) =>
    finalizeWeek(pool, member, monday, request.headers.get('if-match')),
  );
}
