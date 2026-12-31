export const noStoreHeaders = { 'Cache-Control': 'private, no-store' };

/**
 * Answer a crash with a 500 and leave a trace for the operator. Database error
 * messages can quote recipe text, so log only the code and the stack frames.
 */
export function crash(error: unknown, code: string, message: string) {
  const { name, stack = '' } = error instanceof Error ? error : new Error();
  const cause = (error as { code?: unknown } | null)?.code;
  const frames = stack.split('\n').filter((line) => /^\s+at /.test(line));
  console.error([`${code}: ${name} ${cause ?? ''}`, ...frames].join('\n'));
  return failure(500, code, message);
}

export function failure(
  status: number,
  code: string,
  message: string,
  currentRevision?: string,
) {
  return Response.json(
    { error: { code, message, ...(currentRevision && { currentRevision }) } },
    {
      status,
      headers: {
        ...noStoreHeaders,
        ...(currentRevision && { ETag: currentRevision }),
      },
    },
  );
}
