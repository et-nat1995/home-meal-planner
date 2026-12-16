'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RecipeRatings } from './ratings';
import { PreviewShell, type PreviewTab } from '../preview/preview-shell';
import { moveWeek } from './format.mjs';
import { RecipeCards, RecipeEditor, type RecipeForm } from './recipes';
import { ShoppingPanel } from './shopping';
import { WeekPlanner } from './week';
import {
  RequestError,
  request,
  type ListResponse,
  type Recipe,
  type RecipeResponse,
  type Week,
} from './wire';

type RecipeList = { recipes: Recipe[]; hasMore: boolean };
type WeekView = { week: Week; shopping: ListResponse };
type Editor = 'new' | RecipeResponse | null;

async function loadWeek(
  monday: string,
  signal?: AbortSignal,
): Promise<WeekView> {
  const path = '/weeks/' + monday;
  const week = await request<Week>(path, { signal });
  const shopping = await request<ListResponse>(path + '/shopping-list', {
    signal,
  });
  return { week, shopping };
}

function describe(error: unknown) {
  if (error instanceof RequestError && [401, 403].includes(error.status))
    return 'Your household session is no longer available. Sign in again before saving.';
  if (error instanceof RequestError && error.status === 412)
    return 'Someone saved a change first. The latest version is loaded. Review it before trying your change again.';
  return error instanceof Error
    ? error.message
    : 'Something went wrong. Try again.';
}

export function HouseholdPlanner({
  memberName,
  monday,
  children,
}: {
  memberName: string;
  monday: string;
  children: ReactNode;
}) {
  const [tab, setTab] = useState<PreviewTab>('plan');
  const [selectedMonday, setMonday] = useState(monday);
  const [view, setView] = useState<WeekView | null>(null);
  const [recipes, setRecipes] = useState<RecipeList | null>(null);
  const [search, setSearch] = useState<RecipeList | null>(null);
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<Editor>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    loadWeek(selectedMonday, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setView(data);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(describe(cause));
      });
    return () => controller.abort();
  }, [selectedMonday, refreshCount]);

  useEffect(() => {
    const controller = new AbortController();
    request<RecipeList>('/recipes', { signal: controller.signal })
      .then(setRecipes)
      .catch((cause) => {
        if (!controller.signal.aborted) setError(describe(cause));
      });
    return () => controller.abort();
  }, [refreshCount]);

  async function doWork(
    work: () => Promise<void>,
    onConflict?: () => Promise<void>,
  ) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await work();
      return true;
    } catch (cause) {
      setError(describe(cause));
      if (cause instanceof RequestError && cause.status === 412) {
        try {
          await onConflict?.();
          setRefreshCount((count) => count + 1);
        } catch {
          setError(
            'Another change was saved. Reload before trying again; this edit was not applied.',
          );
        }
      }
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const activeView = view?.week.weekStart === selectedMonday ? view : null;
  const path = '/weeks/' + selectedMonday;

  function navigate(nextMonday: string) {
    if (busy) return;
    setError('');
    setStatus('');
    setMonday(nextMonday);
  }

  function changePlan(suffix: string, method: string, body?: unknown) {
    return doWork(async () => {
      if (!activeView) return;
      await request(path + suffix, {
        method,
        body,
        revision: activeView.week.revision,
      });
      setView(await loadWeek(selectedMonday));
      setStatus(
        suffix === '/suggestions'
          ? 'Suggestions checked. Only untouched slots can be filled.'
          : method === 'POST'
            ? 'Week finalized. Your shopping list is ready.'
            : 'Dinner saved.',
      );
      if (suffix === '/finalize') setTab('list');
    });
  }

  function sendShopping(suffix: string, method: string, body?: unknown) {
    return doWork(async () => {
      if (activeView?.shopping.mode !== 'finalized') return;
      const listPath = path + '/shopping-list';
      await request(listPath + suffix, {
        method,
        body,
        revision: activeView.shopping.list.revision,
      });
      setView({
        ...activeView,
        shopping: await request<ListResponse>(listPath),
      });
      setStatus('Shopping list saved.');
    });
  }

  function saveRecipe(form: RecipeForm | { status: 'archived' }) {
    const current = editor && editor !== 'new' ? editor : null;
    return doWork(
      async () => {
        await request(current ? '/recipes/' + current.recipe.id : '/recipes', {
          method: current ? 'PATCH' : 'POST',
          body: form,
          revision: current?.etag,
        });
        setEditor(null);
        setSearch(null);
        setQuery('');
        setRefreshCount((count) => count + 1);
        setStatus('status' in form ? 'Recipe archived.' : 'Recipe saved.');
      },
      async () => {
        if (current) {
          const latest = await request<RecipeResponse>(
            '/recipes/' + current.recipe.id,
          );
          setEditor(latest);
          setError(
            'Someone updated this recipe first. Your input is still here. Latest saved title: ' +
              latest.recipe.title +
              '. Cancel to discard your form, or review and save explicitly to apply your edits.',
          );
        }
      },
    );
  }

  return (
    <PreviewShell
      tab={tab}
      onChangeTab={setTab}
      workspace={{ memberName, actions: children }}
    >
      {error && (
        <div className="workspaceNotice" role="alert">
          <p>{error}</p>
          <a href="/sign-in">Sign in</a>
          {' · '}
          <button
            className="workspaceButton"
            onClick={() => {
              setError('');
              setRefreshCount((count) => count + 1);
            }}
          >
            Reload data
          </button>
        </div>
      )}
      <p
        role="status"
        className={status ? 'workspaceNotice' : 'visuallyHidden'}
      >
        {status}
      </p>
      {tab !== 'recipes' && (
        <div className="workspaceActions weekNav" aria-label="Choose a week">
          <button
            className="workspaceButton"
            disabled={busy}
            onClick={() => navigate(moveWeek(selectedMonday, -1))}
          >
            Previous week
          </button>
          <strong>
            Week of <time dateTime={selectedMonday}>{selectedMonday}</time>
          </strong>
          <button
            className="workspaceButton"
            disabled={busy}
            onClick={() => navigate(moveWeek(selectedMonday, 1))}
          >
            Next week
          </button>
          {selectedMonday !== monday && (
            <button
              className="workspaceButton"
              disabled={busy}
              onClick={() => navigate(monday)}
            >
              This week
            </button>
          )}
        </div>
      )}
      {tab === 'plan' &&
        (activeView ? (
          <WeekPlanner
            week={activeView.week}
            recipes={recipes?.recipes ?? []}
            busy={busy}
            onChange={(date, next) =>
              changePlan(
                '/slots/' + date + '/dinner',
                next ? 'PUT' : 'DELETE',
                next ?? undefined,
              )
            }
            onFinalize={() => void changePlan('/finalize', 'POST')}
            onSuggest={() => void changePlan('/suggestions', 'POST')}
            onShopping={() => setTab('list')}
          />
        ) : (
          !error && <p role="status">Loading the week…</p>
        ))}
      {tab === 'list' &&
        (activeView ? (
          <ShoppingPanel
            result={activeView.shopping}
            busy={busy}
            send={sendShopping}
          />
        ) : (
          !error && <p role="status">Loading the shopping list…</p>
        ))}
      {tab === 'recipes' && (
        <>
          <div className="sectionHead">
            <div>
              <h2>Your recipe box</h2>
              <p>Save the meals you actually make.</p>
            </div>
            <button
              className="primary"
              disabled={busy}
              onClick={() => setEditor('new')}
            >
              Add recipe
            </button>
          </div>
          {editor && (
            <RecipeEditor
              key={editor === 'new' ? 'new' : editor.recipe.id}
              current={editor === 'new' ? null : editor}
              busy={busy}
              onCancel={() => setEditor(null)}
              onSave={(form) => void saveRecipe(form)}
              onArchive={
                editor === 'new'
                  ? undefined
                  : () => void saveRecipe({ status: 'archived' })
              }
            />
          )}
          {editor && editor !== 'new' && !editor.recipe.archived && (
            <RecipeRatings key={editor.recipe.id} recipeId={editor.recipe.id} />
          )}
          <form
            className="workspaceForm listCard"
            onSubmit={(event) => {
              event.preventDefault();
              void doWork(async () =>
                setSearch(
                  await request<RecipeList>(
                    '/recipes?q=' + encodeURIComponent(query.trim()),
                  ),
                ),
              );
            }}
          >
            <label>
              Find a recipe
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div className="workspaceActions">
              <button className="workspaceButton" disabled={busy}>
                Search
              </button>
              {search && (
                <button
                  type="button"
                  className="workspaceButton"
                  onClick={() => {
                    setSearch(null);
                    setQuery('');
                  }}
                >
                  Clear search
                </button>
              )}
            </div>
          </form>
          {(search ?? recipes)?.hasMore && (
            <p>
              Showing the first page. Search by title to find other recipes.
            </p>
          )}
          {recipes || search ? (
            <RecipeCards
              recipes={(search ?? recipes)?.recipes ?? []}
              onOpen={(id) =>
                void doWork(async () =>
                  setEditor(await request<RecipeResponse>('/recipes/' + id)),
                )
              }
            />
          ) : (
            !error && <p role="status">Loading recipes…</p>
          )}
        </>
      )}
    </PreviewShell>
  );
}
