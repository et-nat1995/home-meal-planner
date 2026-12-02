'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { RequestError, request } from './wire';

type Rating = {
  ratings: { adult: number | null; kids: boolean | null; revision: number };
  etag: string;
};

export function RecipeRatings({ recipeId }: { recipeId: string }) {
  const [rating, setRating] = useState<Rating | null>(null);
  const [adult, setAdult] = useState('');
  const [kids, setKids] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const path = '/recipes/' + recipeId + '/ratings';

  function applySavedRatings(value: Rating) {
    setRating(value);
    setAdult(value.ratings.adult == null ? '' : String(value.ratings.adult));
    setKids(value.ratings.kids == null ? '' : String(value.ratings.kids));
  }

  useEffect(() => {
    const controller = new AbortController();
    request<Rating>(path, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) applySavedRatings(value);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setNotice('Ratings could not be loaded.');
      });
    return () => controller.abort();
  }, [path]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rating || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const saved = await request<Rating>(path, {
        method: 'PATCH',
        revision: rating.etag,
        body: {
          adult: adult ? Number(adult) : null,
          kids: kids ? kids === 'true' : null,
        },
      });
      applySavedRatings(saved);
      setNeedsReview(false);
      setNotice('Ratings saved.');
    } catch (error) {
      if (error instanceof RequestError && error.status === 412) {
        try {
          setRating(await request<Rating>(path));
          setNeedsReview(true);
          setNotice(
            'Someone updated the ratings first. Compare their choices with yours before saving again.',
          );
        } catch {
          setNotice(
            'Could not reload the latest ratings. Reopen the recipe before trying again.',
          );
        }
      } else {
        setNotice('Ratings were not saved. Your choices are still here.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="workspaceForm listCard"
      onSubmit={(event) => void submit(event)}
    >
      <h3>Family ratings</h3>
      <p>
        Optional. Suggestions take these shared ratings into account. Unrated
        recipes are still eligible.
      </p>
      {rating && (
        <>
          <label>
            Adult rating
            <select
              value={adult}
              onChange={(event) => setAdult(event.target.value)}
            >
              <option value="">Not rated</option>
              {[1, 2, 3, 4, 5].map((score) => (
                <option key={score} value={score}>
                  {score} / 5
                </option>
              ))}
            </select>
          </label>
          <label>
            Did the kids like it?
            <select
              value={kids}
              onChange={(event) => setKids(event.target.value)}
            >
              <option value="">Not rated</option>
              <option value="true">Yes</option>
              <option value="false">No</option>
            </select>
          </label>
          {needsReview && (
            <p>
              Latest saved: adult {rating.ratings.adult ?? 'not rated'}; kids{' '}
              {rating.ratings.kids === null
                ? 'not rated'
                : rating.ratings.kids
                  ? 'liked it'
                  : 'did not like it'}
              .
            </p>
          )}
          <button className="workspaceButton" disabled={busy}>
            {needsReview ? 'Apply my ratings' : 'Save ratings'}
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </form>
  );
}
