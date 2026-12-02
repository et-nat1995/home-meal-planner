import { getPool } from '../../../../../server/db';
import { getAuthorizedHousehold } from '../../../../../server/household';
import { getAuth } from '../../../../../server/runtime-auth';
import { WeekError, type Week } from '../../../../../server/weeks';

type Member = NonNullable<Awaited<ReturnType<typeof getAuthorizedHousehold>>>;

export async function handleWeek(
  request: Request,
  mutation: boolean,
  action: (pool: ReturnType<typeof getPool>, member: Member) => Promise<Week>,
) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  try {
    const pool = getPool();
    const auth = getAuth();
    if (
      mutation &&
      request.headers.get('origin') !==
        new URL(process.env.BETTER_AUTH_URL!).origin
    )
      throw new WeekError(
        403,
        'ORIGIN_REJECTED',
        'The request must come from this application.',
      );
    const member = await getAuthorizedHousehold(auth, pool, request.headers);
    if (!member) {
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session)
        throw new WeekError(401, 'SESSION_REQUIRED', 'Sign in first.');
      throw new WeekError(
        403,
        'HOUSEHOLD_ACCESS_REQUIRED',
        'Household access is required.',
      );
    }
    const week = await action(pool, member);
    headers.set('ETag', week.revision);
    return Response.json(week, { headers });
  } catch (error) {
    if (error instanceof WeekError) {
      if (error.currentETag) headers.set('ETag', error.currentETag);
      return Response.json(
        {
          error: {
            code: error.code,
            message: error.message,
            ...(error.currentETag && { currentRevision: error.currentETag }),
          },
        },
        { status: error.status, headers },
      );
    }
    return Response.json(
      {
        error: {
          code: 'WEEK_FAILED',
          message: 'The week could not be loaded or changed.',
        },
      },
      { status: 500, headers },
    );
  }
}
