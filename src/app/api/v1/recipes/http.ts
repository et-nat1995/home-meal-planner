import { getPool } from '../../../../server/db';
import { getAuthorizedHousehold } from '../../../../server/household';
import { getAuth } from '../../../../server/runtime-auth';

export const noStoreHeaders = { 'Cache-Control': 'private, no-store' };
const maxBodyBytes = 128 * 1024;

export function failure(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    { headers: noStoreHeaders, status },
  );
}

export function notAuthorized() {
  return failure(
    401,
    'HOUSEHOLD_ACCESS_REQUIRED',
    'Sign in as an authorized household member.',
  );
}

export function isConfiguredOrigin(request: Request) {
  const configuredUrl = process.env.BETTER_AUTH_URL;
  if (!configuredUrl) throw new Error('Recipe origin is not configured');
  return request.headers.get('origin') === new URL(configuredUrl).origin;
}

export async function authorizedHousehold(request: Request) {
  const pool = getPool();
  return {
    pool,
    member: await getAuthorizedHousehold(getAuth(), pool, request.headers),
  };
}

/** Read at most the permitted number of bytes, including for chunked requests. */
async function readRecipeBody(request: Request): Promise<unknown> {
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
      if (bytes > maxBodyBytes) throw new RangeError();
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    if (bytes > maxBodyBytes) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function readJson(
  request: Request,
): Promise<{ data: unknown } | Response> {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
    'application/json'
  )
    return failure(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Recipe details must be sent as JSON.',
    );
  try {
    return { data: await readRecipeBody(request) };
  } catch (error) {
    return error instanceof RangeError
      ? failure(413, 'REQUEST_TOO_LARGE', 'Recipe details are too large.')
      : failure(400, 'INVALID_REQUEST', 'Recipe details could not be read.');
  }
}
