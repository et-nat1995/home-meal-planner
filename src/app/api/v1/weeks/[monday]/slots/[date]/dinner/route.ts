import {
  parseDinner,
  saveDinner,
  WeekError,
} from '../../../../../../../../server/weeks';
import { handleWeek } from '../../../week-http';

type Context = { params: Promise<{ monday: string; date: string }> };

export async function PUT(request: Request, context: Context) {
  const { monday, date } = await context.params;
  return handleWeek(request, true, async (pool, member) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new WeekError(400, 'INVALID_REQUEST', 'Send a valid JSON request.');
    }
    return saveDinner(
      pool,
      member,
      monday,
      date,
      request.headers.get('if-match'),
      parseDinner(body),
    );
  });
}

export async function DELETE(request: Request, context: Context) {
  const { monday, date } = await context.params;
  return handleWeek(request, true, (pool, member) =>
    saveDinner(
      pool,
      member,
      monday,
      date,
      request.headers.get('if-match'),
      null,
    ),
  );
}
