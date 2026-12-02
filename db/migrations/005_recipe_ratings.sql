-- Household ratings are optional and never alter recipe content revisions.
CREATE TABLE recipe_ratings (
  household_id text NOT NULL,
  recipe_id uuid NOT NULL,
  adult smallint CHECK (adult BETWEEN 1 AND 5),
  kids boolean,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  PRIMARY KEY (household_id, recipe_id),
  FOREIGN KEY (household_id, recipe_id) REFERENCES recipes (household_id, id)
);
