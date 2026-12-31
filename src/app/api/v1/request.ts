import { getPool } from '../../../server/db';
import { getAuthorizedHousehold } from '../../../server/household';
import { getAuth } from '../../../server/runtime-auth';
import { failure } from './api-response';

export function accessRequired() {
  return failure(
    403,
    'HOUSEHOLD_ACCESS_REQUIRED',
    'Household access is required.',
  );
}

/** Every route starts here: the page origin of a change, session, membership. */
export async function requireMember(request: Request, change: boolean) {
  const pool = getPool();
  const auth = getAuth();
  if (
    change &&
    request.headers.get('origin') !==
      new URL(process.env.BETTER_AUTH_URL!).origin
  )
    return failure(
      403,
      'ORIGIN_REJECTED',
      'Make changes from the meal planner website.',
    );
  const member = await getAuthorizedHousehold(auth, pool, request.headers);
  if (member) return { pool, member };
  return (await auth.api.getSession({ headers: request.headers }))
    ? accessRequired()
    : failure(401, 'SESSION_REQUIRED', 'Sign in first.');
}

/** Read at most the permitted number of bytes, including for chunked requests. */
async function readBody(request: Request, maxBytes: number): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError();
  let bytes = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new RangeError();
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    if (bytes > maxBytes) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function readJson(
  request: Request,
  maxBytes = 128 * 1024,
): Promise<{ data: unknown } | Response> {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
    'application/json'
  )
    return failure(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Changes must be sent as JSON.',
    );
  try {
    return { data: await readBody(request, maxBytes) };
  } catch (error) {
    return error instanceof RangeError
      ? failure(413, 'REQUEST_TOO_LARGE', 'This change is too large.')
      : failure(400, 'INVALID_REQUEST', 'This change could not be read.');
  }
}
