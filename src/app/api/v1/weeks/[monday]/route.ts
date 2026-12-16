import { getWeek } from '../../../../../server/weeks';
import { handleWeek } from './week-http';

export async function GET(
  request: Request,
  context: { params: Promise<{ monday: string }> },
) {
  const { monday } = await context.params;
  return handleWeek(request, false, (pool, member) =>
    getWeek(pool, member.householdId, monday),
  );
}
