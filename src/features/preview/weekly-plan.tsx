import { days, recipes, type Recipe } from './sample-data';

type WeeklyPlanProps = {
  plan: string[];
  finalized: boolean;
  onChangeMeal: (index: number, recipeId: string) => void;
  onOpenRecipe: (recipe: Recipe) => void;
  onFinalize: () => void;
};

export function WeeklyPlan({
  plan,
  finalized,
  onChangeMeal,
  onOpenRecipe,
  onFinalize,
}: WeeklyPlanProps) {
  const plannedCount = plan.filter(Boolean).length;

  return (
    <>
      <div className="sectionHead">
        <div>
          <div className="eyebrow">THE WEEKLY PLAN</div>
          <h2>What’s for dinner?</h2>
          <p>Make a little space for a good meal together.</p>
        </div>
        <span className="status">
          {finalized ? '● Plan finalized' : '● Draft plan'}
        </span>
      </div>
      <div className="plannerLayout">
        <div className="weekGrid">
          {days.map((day, index) => {
            const recipe = recipes.find((item) => item.id === plan[index]);
            return (
              <article className="dayCard" key={day}>
                <div className="dayTop">
                  <span>{day}</span>
                  <span className="dayMarker">
                    {recipe ? 'DINNER' : 'OPEN'}
                  </span>
                </div>
                {recipe ? (
                  <div className="mealBody">
                    <div
                      className={`mealAccent ${recipe.color}`}
                      aria-hidden="true"
                    >
                      <span>✳</span>
                    </div>
                    <div className="mealDetails">
                      <div className="tiny">
                        {recipe.time.toUpperCase()} · FAMILY DINNER
                      </div>
                      <button
                        className="recipeLink"
                        onClick={() => onOpenRecipe(recipe)}
                      >
                        {recipe.title} <span aria-hidden="true">↗</span>
                      </button>
                      <p>{recipe.description}</p>
                    </div>
                  </div>
                ) : (
                  <div className="emptyMeal">
                    <span aria-hidden="true">＋</span>
                    <div>
                      <strong>Leave it open</strong>
                      <p>Or pick a recipe for tonight.</p>
                    </div>
                  </div>
                )}
                <label className="selectLabel" htmlFor={`meal-${index}`}>
                  Choose dinner for {day}
                </label>
                <select
                  id={`meal-${index}`}
                  value={plan[index]}
                  onChange={(event) => onChangeMeal(index, event.target.value)}
                >
                  <option value="">No meal planned</option>
                  {recipes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </article>
            );
          })}
        </div>
        <aside className="planSummary" aria-label="Plan summary">
          <div
            className="summaryImage"
            role="img"
            aria-label="A family dinner with chicken, lemon and herbs"
          />
          <div className="summaryBody">
            <div className="eyebrow">A LITTLE HEAD START</div>
            <h3>A good week starts here.</h3>
            <p>Gather your meals, then let your shopping list come together.</p>
            <div className="summaryCount">
              <span>Dinners planned</span>
              <strong>
                {plannedCount} <small>/ 4</small>
              </strong>
            </div>
            <button className="primary" onClick={onFinalize}>
              Finalize & see list <span aria-hidden="true">→</span>
            </button>
          </div>
        </aside>
      </div>
      <div className="weekend">
        <div>
          <span aria-hidden="true">✳</span>
          <div>
            <strong>Room for the weekend</strong>
            <p>Friday through Sunday are yours to keep flexible.</p>
          </div>
        </div>
        <span className="weekendTag">FRI — SUN</span>
      </div>
    </>
  );
}
