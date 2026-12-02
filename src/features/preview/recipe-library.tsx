import { recipes, type Recipe } from './sample-data';

export function RecipeLibrary({
  onOpenRecipe,
}: {
  onOpenRecipe: (recipe: Recipe) => void;
}) {
  return (
    <>
      <div className="sectionHead">
        <div>
          <div className="eyebrow">YOUR COLLECTION</div>
          <h2>From the recipe box</h2>
          <p>Explore the sample recipes included in this preview.</p>
        </div>
        <span className="status">{recipes.length} sample recipes</span>
      </div>
      <div className="recipeGrid">
        {recipes.map((recipe) => (
          <button
            className="recipeCard"
            key={recipe.id}
            onClick={() => onOpenRecipe(recipe)}
          >
            <div className={`mealArt ${recipe.color}`} aria-hidden="true">
              <span>✳</span>
            </div>
            <div className="mealBody">
              <div className="tiny">
                FAMILY FAVORITE · {recipe.time.toUpperCase()}
              </div>
              <h3>{recipe.title} ↗</h3>
              <p>{recipe.description}</p>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}
