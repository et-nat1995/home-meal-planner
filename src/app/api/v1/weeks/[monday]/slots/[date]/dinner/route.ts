import { parseDinner, saveDinner } from '../../../../../../../../server/weeks';
import { readJson } from '../../../../../request';
import { handleWeek } from '../../../week-http';

type Context = { params: Promise<{ monday: string; date: string }> };

export async function PUT(request: Request, context: Context) {
  const { monday, date } = await context.params;
  return handleWeek(request, true, async (pool, member) => {
    const body = await readJson(request);
    if (body instanceof Response) return body;
    return saveDinner(
      pool,
      member,
      monday,
      date,
      request.headers.get('if-match'),
      parseDinner(body.data),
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
