'use client';

import type { Day, Dinner, Recipe, Week } from './wire';

const dayNames = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
type DinnerChange =
  Exclude<Dinner, null> | { kind: 'recipe'; recipeId: string } | null;

function DinnerCard({
  day,
  index,
  recipes,
  busy,
  onChange,
}: {
  day: Day;
  index: number;
  recipes: Recipe[];
  busy: boolean;
  onChange: (next: DinnerChange) => Promise<boolean>;
}) {
  const dinner = day.dinner;
  const selected = dinner?.kind === 'recipe' ? dinner.recipeId : '';
  return (
    <article className="dayCard householdDayCard">
      <div className="dayTop">
        <span>{dayNames[index]}</span>
        <time dateTime={day.date}>{day.date.slice(5)}</time>
      </div>
      {day.calendarLabels.length > 0 && (
        <ul className="calendarLabels" aria-label="Calendar observances">
          {day.calendarLabels.map((event) => (
            <li className="status" key={event.key + ':' + event.phase}>
              {event.label}
            </li>
          ))}
        </ul>
      )}
      {dinner?.kind === 'recipe' && (
        <div className="mealBody">
          <strong>{dinner.title}</strong>
          {dinner.archived && <small> · Archived</small>}
        </div>
      )}
      {dinner?.kind === 'recipe' && dinner.ingredients && (
        <details className="mealBody">
          <summary>Recipe for this meal</summary>
          <ul>
            {dinner.ingredients.map((ingredient, index) => (
              <li key={index}>{ingredient.rawText}</li>
            ))}
          </ul>
          <ol>
            {dinner.steps?.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </details>
      )}
      {dinner?.kind === 'note' && <p className="mealBody">{dinner.text}</p>}
      {!dinner && (
        <p className="mealBody">
          {day.editable ? 'No dinner planned' : 'Open'}
        </p>
      )}
      {day.editable && (
        <div className="dinnerControls">
          <label className="selectLabel" htmlFor={'meal-' + day.date}>
            Choose dinner for {dayNames[index]}
          </label>
          <select
            id={'meal-' + day.date}
            value={selected}
            disabled={busy}
            onChange={(event) => {
              const recipeId = event.target.value;
              void onChange(recipeId ? { kind: 'recipe', recipeId } : null);
            }}
          >
            <option value="">No recipe selected</option>
            {selected &&
              !recipes.some((recipe) => recipe.id === selected) &&
              dinner?.kind === 'recipe' && (
                <option value={selected}>{dinner.title}</option>
              )}
            {recipes.map((recipe) => (
              <option key={recipe.id} value={recipe.id}>
                {recipe.title}
              </option>
            ))}
          </select>
          <form
            className="workspaceForm"
            key={dinner?.kind === 'note' ? dinner.text : 'note'}
            onSubmit={(event) => {
              event.preventDefault();
              const text = String(
                new FormData(event.currentTarget).get('mealNote') ?? '',
              ).trim();
              if (text) void onChange({ kind: 'note', text });
            }}
          >
            <label>
              Free-form dinner
              <input
                name="mealNote"
                placeholder="e.g. Leftovers"
                maxLength={250}
                defaultValue={dinner?.kind === 'note' ? dinner.text : ''}
              />
            </label>
            <div className="workspaceActions">
              <button className="workspaceButton" type="submit" disabled={busy}>
                Save note
              </button>
              {dinner && (
                <button
                  type="button"
                  className="workspaceButton"
                  disabled={busy}
                  onClick={() => void onChange(null)}
                >
                  Clear
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </article>
  );
}

export function WeekPlanner({
  week,
  recipes,
  busy,
  onChange,
  onFinalize,
  onSuggest,
  onShopping,
}: {
  week: Week;
  recipes: Recipe[];
  busy: boolean;
  onChange: (date: string, next: DinnerChange) => Promise<boolean>;
  onFinalize: () => void;
  onSuggest: () => void;
  onShopping: () => void;
}) {
  const dayCount = week.days.filter((day) => day.dinner).length;
  return (
    <>
      <div className="sectionHead">
        <div>
          <h2>What’s for dinner?</h2>
          <p>
            {week.mode === 'historical'
              ? 'This past week is read-only.'
              : 'Pick a saved recipe or write in a dinner.'}
          </p>
        </div>
        <span className="status">
          {week.mode === 'finalized'
            ? 'Finalized'
            : week.mode === 'historical'
              ? 'Historical'
              : 'Draft'}
        </span>
      </div>
      {week.calendar.status === 'unavailable' && (
        <p className="workspaceNotice" role="status">
          Holiday calendar unavailable. You can still plan dinners.
        </p>
      )}
      <div className="plannerLayout">
        <div className="weekGrid">
          {week.days.map((day, index) => (
            <DinnerCard
              key={day.date}
              day={day}
              index={index}
              recipes={recipes}
              busy={busy}
              onChange={(next) => onChange(day.date, next)}
            />
          ))}
        </div>
        <aside className="planSummary" aria-label="Plan summary">
          <div className="summaryImage" aria-hidden="true" />
          <div className="summaryBody householdSummaryBody">
            <h3>Your week at a glance</h3>
            <div className="summaryCount">
              <span>Dinners planned</span>
              <strong>
                {dayCount} <small>/ 4</small>
              </strong>
            </div>
            {(week.mode === 'finalized' ||
              (week.mode === 'draft' && week.canEdit)) && (
              <div className="summaryActions">
                {week.mode === 'draft' && week.canEdit && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={onFinalize}
                  >
                    Finalize &amp; see list →
                  </button>
                )}
                {week.mode === 'draft' && week.canEdit && (
                  <button
                    className="workspaceButton"
                    disabled={busy}
                    onClick={onSuggest}
                  >
                    Suggest dinners for open slots
                  </button>
                )}
                {week.mode === 'finalized' && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={onShopping}
                  >
                    Open shopping list →
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
