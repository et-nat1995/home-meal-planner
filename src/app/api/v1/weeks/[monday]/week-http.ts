import { WeekError, type Week } from '../../../../../server/weeks';
import { crash, failure, noStoreHeaders } from '../../api-response';
import { requireMember } from '../../request';

type Access = Exclude<Awaited<ReturnType<typeof requireMember>>, Response>;

export async function handleWeek(
  request: Request,
  mutation: boolean,
  action: (
    pool: Access['pool'],
    member: Access['member'],
  ) => Promise<Week | Response>,
) {
  try {
    const access = await requireMember(request, mutation);
    if (access instanceof Response) return access;
    const week = await action(access.pool, access.member);
    if (week instanceof Response) return week;
    return Response.json(week, {
      headers: { ...noStoreHeaders, ETag: week.revision },
    });
  } catch (error) {
    if (error instanceof WeekError)
      return failure(
        error.status,
        error.code,
        error.message,
        error.currentETag,
      );
    return crash(
      error,
      'WEEK_FAILED',
      'The week could not be loaded or changed.',
    );
  }
}
