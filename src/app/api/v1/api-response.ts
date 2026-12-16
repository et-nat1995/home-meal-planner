export const noStoreHeaders = { 'Cache-Control': 'private, no-store' };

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
