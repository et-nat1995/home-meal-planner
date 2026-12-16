/** Formatting and precondition evaluation only; call after authorization and under the write lock. */
export type RevisionScope = 'recipe' | 'plan' | 'list';

const RESOURCE_KEY = /^[A-Za-z0-9_-]+$/;
const SINGLE_STRONG_TAG = /^"[a-z0-9_-]+"$/i;

export function revisionTag(
  scope: RevisionScope,
  resourceKey: string,
  revision: number,
): string {
  // Persisted callers must provide an aggregate-specific ID; a virtual plan
  // provides a household-scoped stable key, a date, and revision 0.
  if (
    !RESOURCE_KEY.test(resourceKey) ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  ) {
    throw new TypeError('Invalid revision tag input');
  }
  return `"${scope}-${resourceKey}-${revision}"`;
}

export type Precondition =
  | { ok: true }
  | { ok: false; status: 400; code: 'INVALID_REQUEST' }
  | { ok: false; status: 428; code: 'PRECONDITION_REQUIRED' }
  | { ok: false; status: 412; code: 'STALE_REVISION'; currentETag: string };

/** This API requires one strong tag returned by the server, not '*' or a tag list. */
export function requireRevision(
  ifMatch: string | null,
  currentETag: string,
): Precondition {
  if (ifMatch === null)
    return { ok: false, status: 428, code: 'PRECONDITION_REQUIRED' };
  const tag = ifMatch.trim();
  if (!SINGLE_STRONG_TAG.test(tag)) {
    return { ok: false, status: 400, code: 'INVALID_REQUEST' };
  }
  if (tag !== currentETag)
    return { ok: false, status: 412, code: 'STALE_REVISION', currentETag };
  return { ok: true };
}
